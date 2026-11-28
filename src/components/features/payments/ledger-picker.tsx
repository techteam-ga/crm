import { Search } from "lucide-react";
import Link from "next/link";
import { Button, Card, EmptyState, Field, FilterBar, Input } from "@/components/ui";

/** Global Customer Ledger (P21) step 1: find a customer, then open that customer's ledger. */
export function LedgerPicker({
  term,
  results,
  basePath = "/ledger",
}: {
  term?: string;
  results: { id: string; name: string; phone: string | null }[] | null;
  basePath?: string;
}) {
  return (
    <>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-80">
          <Field label="Find a customer" htmlFor="lp-q">
            <Input
              id="lp-q"
              name="q"
              maxLength={60}
              defaultValue={term}
              placeholder="Customer name or phone"
              autoComplete="off"
            />
          </Field>
        </div>
        <Button type="submit">
          <Search className="h-4 w-4" aria-hidden /> Search
        </Button>
      </FilterBar>
      <Card className="p-0">
        {results === null ? (
          <EmptyState
            title="Choose a customer"
            description="Search by name or phone to open that customer's ledger."
          />
        ) : results.length === 0 ? (
          <EmptyState
            title="No customers found"
            description="Try a different name or phone number."
          />
        ) : (
          <ul className="divide-line divide-y" aria-label="Matching customers">
            {results.map((c) => (
              <li key={c.id}>
                <Link
                  href={`${basePath}?customer=${c.id}`}
                  className="hover:bg-table-head flex items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="font-medium">{c.name}</span>
                  <span className="text-muted text-[13px]">{c.phone ?? "No phone"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
