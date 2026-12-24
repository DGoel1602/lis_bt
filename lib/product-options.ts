export const collections = [
  "Readymade Suits",
  "Anarkalis",
  "Gowns",
  "Lehangas",
  "Menswear",
  "Girls Kids Dresses",
  "Boys Kids Dresses",
  "Jewellery",
  "Sarees",
  "Blouses",
  "Indo Western",
  "Dupattas",
];

export const sizes = [
  "Unstitched",
  "Customized",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "XXL",
  "3XL",
  "4XL",
  "5XL",
  "6XL",
  "7XL",
  "8XL",
  "9XL",
  "10XL",
  "0-6 months",
  "6-12 months",
  "1-2 years",
  "2-3 years",
  "3-4 years",
  "4-5 years",
  "5-6 years",
  "6-7 years",
  "7-8 years",
  "8-9 years",
  "9-10 years",
  "10-11 years",
  "11-12 years",
  "12-13 years",
  "13-14 years",
  "14-15 years",
  "One Size",
];

export const dispatchOptions = [
  "Ready to be shipped!",
  "Will be shipped in 10-15 days.",
];

export function getDispatchText(dispatch: string) {
  // Existing products keep their saved value until they are edited.
  return dispatch === "Will be shipped in 15-20 days."
    ? dispatchOptions[1]
    : dispatch;
}
