import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, Button, EmptyState, ErrorState, LoadingState } from "@/components/ui";
import { cn } from "@/lib/cn";

describe("cn", () => {
  it("merges conflicting tailwind classes", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});

describe("ui foundation", () => {
  it("disables a loading button", () => {
    render(<Button loading>Save</Button>);
    expect(screen.getByRole("button")).toBeDisabled();
  });
  it("renders a badge", () => {
    render(<Badge tone="paid">Paid</Badge>);
    expect(screen.getByText("Paid")).toBeInTheDocument();
  });
  it("renders loading, empty and error states accessibly", () => {
    render(
      <>
        <LoadingState label="Loading rows" />
        <EmptyState title="No data" />
        <ErrorState description="Failed" />
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading rows");
    expect(screen.getByText("No data")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
  });
});
