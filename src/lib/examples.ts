// Public example notes: tasks the Assistant did end to end and the Referee accepted.
// Each opens read-only at /s/<token> (a note_shares link anyone can open), with its code and runs.

export type Example = {
  readonly id: string;
  readonly title: string;
  /** What was asked, in one line. */
  readonly task: string;
  /** The headline result the note reached. */
  readonly result: string;
  /** What a good result looks like, and where that comes from. */
  readonly standard: string;
  /** The Referee's score out of 100. */
  readonly score: number;
  readonly tags: readonly string[];
  readonly token: string;
} & (
  /** The note's main figure (public/showcase/examples/<id>.webp) and what it shows. */
  | { readonly image: string; readonly alt: string; readonly headline?: undefined }
  /** For a note with no figure: its key number, shown large where the picture would be. */
  | { readonly headline: { readonly value: string; readonly label: string }; readonly image?: undefined; readonly alt?: undefined }
);

type Input = Omit<Example, "image" | "alt" | "headline"> & ({ alt: string } | { headline: { value: string; label: string } });
const ex = (e: Input): Example => ("alt" in e ? { ...e, image: `/showcase/examples/${e.id}.webp` } : e) as Example;

const ALL: readonly Example[] = [
  ex({
    id: "t10", title: "Fine-tune a small language model", tags: ["LLM", "GPU"],
    task: "LoRA fine-tune of Qwen2.5-0.5B on Alpaca, then compare it with the base model.",
    result: "Held-out loss 1.788 → 1.564. IFEval and an MMLU subset checked for what the tuning cost.",
    standard: "Qwen2.5-0.5B-Instruct IFEval 27.9 (arXiv 2412.15115)",
    score: 85, token: "dbPED1B6rezTpWYhjwTFXw",
    headline: { value: "1.788 → 1.564", label: "Held-out loss, before and after tuning" },
  }),
  ex({
    id: "t02", title: "Predict census income", tags: ["Tabular", "Classification"],
    task: "Predict whether income is over $50K on the UCI Adult census data.",
    result: "Accuracy 0.878 (95% CI 0.871–0.885), AUC 0.933.",
    standard: "Tuned gradient boosting 0.872–0.874 (arXiv 2106.11959)",
    score: 92, token: "djvTrQpCwmPIB7-qq0SrCw",
    headline: { value: "0.878", label: "Accuracy on held-out census data · AUC 0.933" },
  }),
  ex({
    id: "t07", title: "Detect card fraud", tags: ["Imbalanced", "Classification"],
    task: "Find fraudulent card transactions where 0.17% are fraud.",
    result: "LightGBM PR-AUC 0.859 ± 0.032 over 5 seeds; logistic regression 0.715.",
    standard: "PR-AUC 0.82–0.87 in published work",
    score: 86, token: "gfJ5wQ_lZwG5_uPOGc9zbA",
    alt: "Cost against threshold, and precision against recall for three models",
  }),
  ex({
    id: "t08", title: "Price California houses", tags: ["Tabular", "Regression"],
    task: "Predict median house value on the California housing data.",
    result: "RMSE 0.400, R² 0.878 on held-out data.",
    standard: "RMSE 0.423–0.437 (arXiv 2106.11959)",
    score: 89, token: "C5Kc8ogf8iEsmfnaexXUtA",
    alt: "SHAP values: which features moved the predicted price most",
  }),
  ex({
    id: "t03", title: "Forecast electricity demand", tags: ["Time series"],
    task: "Forecast 30 days of Brazil's national electricity demand.",
    result: "Held-out MAPE 3.46%, 32% below the seasonal-naive baseline (5.11%).",
    standard: "About 3.5–4% MAPE in published national-demand forecasts",
    score: 85, token: "KneAwg2mRf_h8EiPRAEjNQ",
    alt: "30-day forecasts from five models against actual demand",
  }),
  ex({
    id: "t06", title: "Clean a month of NYC taxi trips", tags: ["Data engineering"],
    task: "Load, check and clean January 2024 yellow-taxi trips into a tidy table.",
    result: "2,964,624 rows × 19 columns, an exact match with the reference figures.",
    standard: "Reference row counts, top zones and tip rates",
    score: 91, token: "psUfB_2ucKN2Nb-vIQ_J8g",
    alt: "Top pickup zones, fare per mile by hour, and tip rate by payment type",
  }),
  ex({
    id: "t09", title: "Merge World Bank indicators", tags: ["Data engineering"],
    task: "Join GDP, population and life expectancy into one panel by country and year.",
    result: "217 economies × 66 years, one row per country and year, aggregates removed.",
    standard: "Unique (country, year) keys, values in plausible ranges",
    score: 91, token: "YaD4gRnVrshU0QHPg-jsSA",
    alt: "Life expectancy against GDP per capita for 199 economies in 2024",
  }),
];

// Figures first: a picture of a chart reads faster on a card than a log or a table.
const ORDER = ["t07", "t03", "t08", "t09", "t06", "t10", "t02"];
export const EXAMPLES: readonly Example[] = [...ALL].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
