


export interface Check {
  label: string;
  detail: string;
  state: "ready" | "blocked" | "pending";
  status: string;
}

export { default } from "../../console/components/studio/release-review-dialog/ReleaseReviewDialog";
