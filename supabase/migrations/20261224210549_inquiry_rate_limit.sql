BEGIN;

CREATE TABLE public.inquiry_send_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX inquiry_send_attempts_user_time
  ON public.inquiry_send_attempts (user_id, created_at);

ALTER TABLE public.inquiry_send_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inquiry_send_attempts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.inquiry_send_attempts_id_seq FROM PUBLIC, anon, authenticated;

-- Reserve an attempt before contacting the mail provider. Retries count toward
-- the same limits; Resend idempotency keys separately prevent duplicate emails.
CREATE FUNCTION public.claim_inquiry_send(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz;
  v_count integer;
  v_last timestamptz;
  v_first timestamptz;
  v_retry_after integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Inquiry reference required' USING ERRCODE = '22023';
  END IF;

  -- Serialize claims for one account across all application instances.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));
  v_now := pg_catalog.clock_timestamp();

  DELETE FROM public.inquiry_send_attempts
  WHERE user_id = v_user_id AND created_at <= v_now - interval '24 hours';

  SELECT count(*), max(created_at), min(created_at)
    INTO v_count, v_last, v_first
  FROM public.inquiry_send_attempts
  WHERE user_id = v_user_id;

  IF v_count >= 10 THEN
    v_retry_after := greatest(1, ceil(extract(epoch FROM v_first + interval '24 hours' - v_now))::integer);
  ELSIF v_last > v_now - interval '60 seconds' THEN
    v_retry_after := greatest(1, ceil(extract(epoch FROM v_last + interval '60 seconds' - v_now))::integer);
  ELSE
    INSERT INTO public.inquiry_send_attempts (user_id, request_id, created_at)
    VALUES (v_user_id, p_request_id, v_now);
    RETURN jsonb_build_object('allowed', true, 'retry_after_seconds', 0);
  END IF;

  RETURN jsonb_build_object('allowed', false, 'retry_after_seconds', v_retry_after);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_inquiry_send(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_inquiry_send(uuid) TO authenticated;

COMMIT;
