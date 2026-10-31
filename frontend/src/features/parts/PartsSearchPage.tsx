import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useGetBookingQuery,
  useLazySearchPartsQuery,
  usePartCategoriesQuery,
} from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import { Button, Card, EmptyState, Field, LoadingState, PageHeader } from "../../components/ui";
import type { PartSearchOffer } from "../../types";
import { googleMapsSearchUrl } from "../../lib/maps";

function OfferRow({ offer }: { offer: PartSearchOffer }) {
  return (
    <li className="ui-card p-4 space-y-2 hover:shadow-md transition-shadow">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="font-semibold text-sm">{offer.shop_name}</p>
          <p className="text-xs opacity-60">
            {offer.product_brand} {offer.product_name}
            {offer.product_unit ? ` · ${offer.product_unit}` : ""}
          </p>
        </div>
        <div className="text-right">
          {offer.list_price && offer.discount_percent && Number(offer.discount_percent) > 0 ? (
            <>
              <p className="text-xs text-muted line-through">₹{offer.list_price}</p>
              <p className="font-display text-xl font-bold text-[var(--color-forest)]">₹{offer.price}</p>
              <p className="text-[10px] font-semibold text-[var(--color-amber)]">{offer.discount_percent}% off</p>
            </>
          ) : (
            <p className="font-display text-xl font-bold text-[var(--color-forest)]">₹{offer.price}</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-65">
        <span>{offer.distance_km} km</span>
        <span>{offer.in_stock ? `${offer.quantity} in stock` : "Out of stock"}</span>
        {offer.last_updated && (
          <span>Updated {new Date(offer.last_updated).toLocaleDateString("en-IN")}</span>
        )}
      </div>
      <p className="text-xs opacity-55">{offer.shop_address}, {offer.shop_city}</p>
      <div className="flex flex-wrap gap-2">
        {offer.shop_phone && (
          <a href={`tel:${offer.shop_phone}`} className="ui-btn ui-btn-secondary text-xs no-underline">
            Call
          </a>
        )}
        <a
          href={googleMapsSearchUrl(Number(offer.shop_latitude), Number(offer.shop_longitude))}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-btn ui-btn-primary text-xs no-underline"
        >
          Open in maps
        </a>
      </div>
    </li>
  );
}

export default function PartsSearchPage() {
  const user = useAppSelector((s) => s.auth.user);
  const [searchParams] = useSearchParams();
  const bookingId = Number(searchParams.get("booking")) || 0;
  const initialQ = searchParams.get("q") || "";

  const { data: categories = [] } = usePartCategoriesQuery();
  const { data: booking } = useGetBookingQuery(bookingId, { skip: !bookingId });
  const [searchParts, { data: results = [], isFetching }] = useLazySearchPartsQuery();

  const [q, setQ] = useState(initialQ);
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<"price" | "distance">("price");
  const [lat, setLat] = useState(Number(user?.latitude) || 13.0827);
  const [lng, setLng] = useState(Number(user?.longitude) || 80.2707);
  const { enqueueSnackbar } = useSnackbar();

  const runSearch = () => {
    searchParts({ lat, lng, q, category: category || undefined, sort });
  };

  useEffect(() => {
    if (booking) {
      setLat(Number(booking.latitude));
      setLng(Number(booking.longitude));
    }
  }, [booking]);

  useEffect(() => {
    runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialQ) setQ(initialQ);
  }, [initialQ]);

  return (
    <div className="animate-fade-up space-y-4 max-w-3xl">
      <PageHeader
        title="Parts nearby"
        subtitle={
          booking
            ? `Comparing shops near booking ${booking.booking_number}`
            : "Search spare parts by price and distance (Chennai pilot)"
        }
      />

      <Card className="p-4 space-y-3 surface-elevated">
        <Field
          label="Search"
          placeholder="e.g. engine oil, brake shoes"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="grid sm:grid-cols-2 gap-3 md:flex md:flex-wrap md:items-end">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Category</span>
            <select
              className="ui-field"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Sort by</span>
            <select
              className="ui-field"
              value={sort}
              onChange={(e) => setSort(e.target.value as "price" | "distance")}
            >
              <option value="price">Lowest price</option>
              <option value="distance">Nearest</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={runSearch} disabled={isFetching}>
            {isFetching ? "Searching…" : "Search"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  setLat(pos.coords.latitude);
                  setLng(pos.coords.longitude);
                  enqueueSnackbar("Using your GPS location", { variant: "success" });
                  searchParts({
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    q,
                    category: category || undefined,
                    sort,
                  });
                },
                () => enqueueSnackbar("Could not get GPS", { variant: "error" }),
              );
            }}
          >
            Use GPS
          </Button>
        </div>
        <p className="text-xs opacity-50">
          Location: {lat.toFixed(4)}, {lng.toFixed(4)} · Prices maintained by admin (pilot)
        </p>
      </Card>

      {isFetching && results.length === 0 ? (
        <LoadingState label="Searching shops" />
      ) : results.length === 0 ? (
        <EmptyState
          title="No offers found"
          description="Try a broader search term, increase radius, or run seed_parts on the backend."
        />
      ) : (
        <ul className="space-y-3">
          {results.map((offer) => (
            <OfferRow key={`${offer.shop_id}-${offer.product_id}`} offer={offer} />
          ))}
        </ul>
      )}
    </div>
  );
}
