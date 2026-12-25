import { z } from "zod";

export const productSchema = z.object({
  title: z.string().trim().min(2, "Title must have at least 2 characters"),
  type: z.string().trim().min(2, "Category must have at least 2 characters"),
  sizes: z.array(z.string().trim().min(1)).min(1, "Select at least one size"),
  dispatch: z.string().trim().min(1, "Dispatch information is required"),
  inStock: z.boolean(),
  media: z.array(z.string().trim().min(1)).min(1, "Add at least one image or video"),
  description: z.string().trim().min(2, "Description must have at least 2 characters"),
  price: z.number().finite().min(1, "Price must be at least 1"),
  customPrice: z.number().finite().min(1, "Customized price must be at least 1"),
  unstitchPrice: z.number().finite().min(1, "Unstitched price must be at least 1"),
  salePercent: z.number().refine((value) => [0, 10, 20, 30, 40, 50].includes(value), "Choose a valid sale percentage").optional(),
}).strict();

export const productUpdateSchema = productSchema.partial().extend({
  id: z.string().trim().min(1, "Product ID is required"),
}).strict().refine(
  (product) => Object.entries(product).some(([key, value]) => key !== "id" && value !== undefined),
  { message: "Provide at least one field to update" },
);
