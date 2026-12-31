import Category, { generateMetadata as categoryMetadata } from "../catalog-query/tail-lights/view";

// The default listing is entirely repository-backed. All selections and
// pagination use the same renderer with live parameters in middleware.
export function generateMetadata() {
  return categoryMetadata({ searchParams: Promise.resolve({}) });
}

export default function Directory() {
  return Category({ searchParams: Promise.resolve({}) });
}
