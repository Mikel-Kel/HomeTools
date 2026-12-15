import type { SecurityQuote } from "@/contracts/home";

/* Titre affiché dans les marchés de l'accueil (paramètres + cours). */
export interface SecuritySummary
  extends SecurityQuote {
  description: string;
  isin: string | null;
  currency: string | null;
  value: number;
}
