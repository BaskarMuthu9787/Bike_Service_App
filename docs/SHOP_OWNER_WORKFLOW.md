# Shop owner workflow

Portal: **`/shop`** · Role: `shop_owner`

## Onboarding

1. Register as shop owner or use demo `shop@demo.com` / `Shop@123`
2. Complete shop profile; **admin approval** for visibility in parts search

## Day-to-day

| Tab | Purpose |
|-----|---------|
| Overview | KPIs, SKU count |
| Stock & import | CSV/Excel/PDF/image → review → submit catalog |
| Mechanic discounts | % off rules by visit/spend |
| Record sale | Sell to mechanic; stock decrement; discount history |

## Mechanic interaction

Mechanics search **`/parts`** — see shop stock, distance, B2B price if purchase history qualifies.

## Admin

`POST /parts/shop/owners/{id}/approve/` or Django admin.

## HTML detail

See **§6 Shop owner** and **§6.1 SKU import** in [Chennai_BikeCare_Application_Workflow.html](Chennai_BikeCare_Application_Workflow.html).