import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ShopOwnerPortal from "../features/shop/ShopOwnerPortal";
import AppLayout from "../layouts/AppLayout";
import { mobileNumber, repeatedSkus, rowProblem } from "../lib/shopImport";
import { renderPage } from "./renderPage";

const sent: { url: string; method: string; body: unknown }[] = [];
let replies: Record<string, unknown> = {};

const profile = {
  id: 1,
  approval_status: "approved",
  rejection_reason: "",
  user_name: "Mani",
  shop: { id: 1, name: "Velachery Spares", address_line: "1 Road", city: "Chennai", pincode: "", phone: "" },
};
const sale = {
  id: 7,
  sale_type: "walk_in",
  mechanic: null,
  buyer_name: "Ravi",
  customer_name: "Ravi",
  customer_phone: "9876501234",
  subtotal: "200.00",
  discount_amount: "20.00",
  total: "180.00",
  notes: "",
  payment_status: "pending",
  payment_method: "account",
  created_at: "2026-12-30T10:00:00Z",
  lines: [{ id: 1, product: 1, product_name: "Brake pad", quantity: 2, unit_price: "100.00", line_total: "180.00" }],
};
const row = (extra: object) => ({ sku: "A1", name: "Pad", price: "10", quantity: 1, unit: "piece", ...extra });

beforeEach(() => {
  sent.length = 0;
  replies = {
    "/shop/me/": profile,
    "/shop/stock/": [
      { id: 1, sku: "A1", price: "100.00", quantity: 9, updated_at: "", product: { id: 1, name: "Brake pad", brand: "", unit: "piece" } },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const method = request.method;
      const body = method === "GET" ? null : await request.clone().json().catch(() => null);
      sent.push({ url: request.url, method, body });
      const key = Object.keys(replies).find((path) => request.url.includes(path));
      return new Response(JSON.stringify(key ? replies[key] : []), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async (tab: string) => {
  renderPage(<ShopOwnerPortal />, { role: "shop_owner" });
  fireEvent.click(await screen.findByRole("button", { name: tab }));
};

describe("shop portal", () => {
  it("recognises a returning walk-in customer and gives the offer", async () => {
    replies["/customers/lookup/"] = {
      phone: "9876501234", returning: true, name: "Ravi", purchase_count: 3, total_spend: "900.00",
      unpaid: "0.00", last_purchase: "2026-12-30T10:00:00Z", discount_percent: "10.00",
    };
    await open("Record sale");
    fireEvent.click(screen.getByRole("button", { name: "Walk-in customer" }));
    fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: "+91 98765 01234" } });
    expect(await screen.findByText("Ravi is back")).toBeInTheDocument();
    expect(screen.getByText("Offer today: 10% off")).toBeInTheDocument();

    fireEvent.change(await screen.findByDisplayValue("Product from your stock"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to sale" }));
    expect(screen.getByText("₹90.00")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Record walk-in sale/ }));
    await waitFor(() => expect(sent.find((c) => c.method === "POST")?.body).toMatchObject({ customer_phone: "9876501234" }));
  });

  it("makes an offer for walk-in customers and refuses 150%", async () => {
    await open("Offers");
    fireEvent.click(screen.getByRole("button", { name: "Walk-in customers" }));
    const percent = screen.getByLabelText(/Discount %/);
    fireEvent.change(percent, { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Save offer" }));
    expect(sent.some((c) => c.method === "POST")).toBe(false);
    fireEvent.change(percent, { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Save offer" }));
    await waitFor(() =>
      expect(sent.find((c) => c.method === "POST")?.body).toMatchObject({ audience: "customer", mechanic: null }),
    );
  });

  it("shows the history and everything one buyer bought", async () => {
    replies["/sales/history/"] = {
      count: 1, page: 1, pages: 1, paid_total: "0.00", unpaid_total: "180.00", discount_total: "20.00", results: [sale],
    };
    await open("Sales history");
    expect(await screen.findByText("Brake pad × 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not paid" }));
    await waitFor(() => expect(sent.some((c) => c.url.includes("status=pending"))).toBe(true));
    fireEvent.click(await screen.findByRole("button", { name: /Ravi/ }));
    expect(await screen.findByText(/Showing everything bought by/)).toBeInTheDocument();
    await waitFor(() => expect(sent.some((c) => c.url.includes("phone=9876501234"))).toBe(true));
  });

  it("shows wrong import rows, lets the owner correct them, and adds to stock", async () => {
    replies["/inventory/imports/"] = [
      {
        id: 5, original_filename: "s.csv", source_type: "csv", status: "pending_review", rows_total: 2, rows_imported: 0,
        rows_failed: 0, error_details: [], created_at: "2026-12-30T10:00:00Z",
        preview_rows: [row({}), row({ sku: "B2", price: "abc", row_number: 3, error: "x" })],
      },
    ];
    await open("Stock upload");
    expect(await screen.findByText(/Line 3: Price must be a number/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Save 1 row" }).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Price, row 2"), { target: { value: "320" } });
    fireEvent.click(screen.getByRole("button", { name: /Add to my stock/ }));
    const panel = document.getElementById("inventory-review-panel")!;
    fireEvent.click(within(panel).getAllByRole("button", { name: "Save 2 rows" })[0]);
    await waitFor(() => expect(sent.find((c) => c.url.includes("/submit/"))?.body).toMatchObject({ mode: "add" }));
  });
});

describe("unknown column names", () => {
  it("closes the review box after Cancel, also while the list is still old", async () => {
    replies["/shop/inventory/imports/"] = [
      {
        id: 8, original_filename: "a.csv", source_type: "csv", status: "pending_review", rows_total: 1,
        rows_imported: 0, rows_failed: 0, error_details: [], preview_rows: [row({})], created_at: "2027-01-01T10:00:00Z",
      },
    ];
    await open("Stock upload");
    await screen.findByText("Check your file before saving");
    fireEvent.click(screen.getAllByRole("button", { name: "Cancel" })[0]);
    await waitFor(() => expect(screen.queryByText("Check your file before saving")).toBeNull());
  });


  it("asks which column is which and sends the choice", async () => {
    replies["/shop/inventory/imports/"] = [
      {
        id: 9, original_filename: "my-stock.xlsx", source_type: "xlsx", status: "uploaded", rows_total: 0,
        rows_imported: 0, rows_failed: 0, error_details: [], preview_rows: [], created_at: "2027-01-01T10:00:00Z",
        extraction_metadata: { samples: { "Item details": "Horn", MRP: "99", "Pieces left": "4" }, guess: { price: "MRP" } },
      },
    ];
    await open("Stock upload");
    const pick = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await screen.findByText("Which column is which?");
    const save = screen.getByRole("button", { name: "Use these columns" }) as HTMLButtonElement;
    expect((screen.getByLabelText("Price") as HTMLSelectElement).value).toBe("MRP");
    expect(save.disabled).toBe(true);
    pick("Name of the item", "Item details");
    pick("Quantity in stock", "MRP");
    pick("SKU or part number", "__from_name__");
    pick("Unit (piece, box, litre)", "__same_unit__");
    expect(screen.getByRole("alert").textContent).toContain("MRP is chosen twice");
    pick("Quantity in stock", "Pieces left");
    pick("Unit for all items", "pair");
    fireEvent.click(save);
    await waitFor(() => expect(sent.find((r) => r.url.includes("/import/9/columns/"))?.body).toEqual({
      columns: {
        name: "Item details", price: "MRP", quantity: "Pieces left", sku: "__from_name__", unit: "__same_unit__",
      },
      unit: "pair",
    }));
  });
});

describe("top bar", () => {
  it("has no extra menu for a shop owner, who has tabs on the page", () => {
    renderPage(<AppLayout />, { role: "shop_owner" });
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("button", { name: "Logout" })).toBeTruthy();
  });
  it("still has the menu for a mechanic", () => {
    renderPage(<AppLayout />, { role: "mechanic" });
    expect(screen.getAllByText("Nearby jobs").length).toBeGreaterThan(0);
  });
});

describe("import checks", () => {
  it("names every problem in a row", () => {
    expect(rowProblem(row({}))).toBe("");
    expect(rowProblem(row({ price: "1,200.50", quantity: "0" }))).toBe("");
    expect(rowProblem(row({ sku: " ", quantity: "2.5" }))).toBe("SKU is missing, quantity must be a whole number");
    expect(rowProblem(row({ price: "", quantity: "-1" }))).toBe("Price is missing, quantity must be a whole number");
  });

  it("finds repeated SKUs and reads mobile numbers", () => {
    expect(repeatedSkus([row({}), row({ sku: "A1 " }), row({ sku: "B" })])).toEqual(["A1"]);
    expect(["+91 98765 01234", "09876501234", "98765", "1234567890"].map(mobileNumber)).toEqual([
      "9876501234", "9876501234", "", "",
    ]);
  });
});
