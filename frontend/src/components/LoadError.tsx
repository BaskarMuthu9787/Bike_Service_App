import { Button, EmptyState } from "./ui";

/** Loading failed. Never show this as "you have none". */
export default function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      title="Could not load this page"
      description="Check your internet connection. Your data is safe."
      action={
        <Button type="button" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}
