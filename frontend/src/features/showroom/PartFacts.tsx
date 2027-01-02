import { PrivatePhoto, showroomPhotoPath } from "../../components/Photos";
import { googleMapsSearchUrl } from "../../lib/maps";
import type { ShowroomOrder, ShowroomRequest } from "../../types";

/** Which part, for which car, for which garage. */
export default function PartFacts({ item }: { item: ShowroomRequest | ShowroomOrder }) {
  const { garage } = item;
  return (
    <div className="flex flex-wrap gap-4">
      {item.has_photo && <PrivatePhoto path={showroomPhotoPath(item.part, "photo")} alt={`Old part: ${item.name}`} />}
      <div className="min-w-0 flex-1 text-sm">
        <p className="m-0 text-lg font-bold leading-tight">
          {item.name}
          {item.quantity > 1 ? ` × ${item.quantity}` : ""}
        </p>
        {item.part_number && <p className="m-0">Part number {item.part_number}</p>}
        <p className="m-0 mt-1">
          {item.car}, {item.year}, {item.fuel}
        </p>
        <p className="m-0">
          Chassis number: {item.vin ? <strong className="font-mono">{item.vin}</strong> : "not given, ask the garage"}
        </p>
        <p className="m-0 mt-1 text-muted">
          {garage.name}
          {garage.phone && (
            <>
              ,{" "}
              <a href={`tel:${garage.phone}`} className="font-semibold text-[var(--color-leaf)]">
                {garage.phone}
              </a>
            </>
          )}
          {garage.lat != null && garage.lng != null && (
            <>
              ,{" "}
              <a
                href={googleMapsSearchUrl(garage.lat, garage.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--color-leaf)]"
              >
                map
              </a>
            </>
          )}
          . Job {item.reference}
        </p>
      </div>
    </div>
  );
}
