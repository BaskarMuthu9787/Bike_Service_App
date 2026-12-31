import { useEffect } from "react";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

// Fix default marker icons in Vite
// @ts-expect-error leaflet icon patch
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function FitBounds({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length < 2) return;
    map.fitBounds(L.latLngBounds(positions), { padding: [36, 36], maxZoom: 15 });
  }, [map, positions]);
  return null;
}

interface Props {
  lat: number;
  lng: number;
  onChange?: (lat: number, lng: number) => void;
  height?: string;
  markers?: { lat: number; lng: number; label?: string }[];
  centerLabel?: string;
  routePositions?: [number, number][];
  fitRoute?: boolean;
}

export default function LocationMap({
  lat,
  lng,
  onChange,
  height = "280px",
  markers = [],
  centerLabel = "Selected location",
  routePositions,
  fitRoute = false,
}: Props) {
  const route = routePositions && routePositions.length >= 2 ? routePositions : undefined;

  return (
    <div style={{ height }} className="overflow-hidden rounded-xl border border-black/10">
      <MapContainer center={[lat, lng]} zoom={13} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {onChange && <ClickHandler onPick={onChange} />}
        {fitRoute && route && <FitBounds positions={route} />}
        <Marker position={[lat, lng]}>
          <Popup>{centerLabel}</Popup>
        </Marker>
        {markers.map((m, i) => (
          <Marker key={i} position={[m.lat, m.lng]}>
            <Popup>{m.label || "Mechanic"}</Popup>
          </Marker>
        ))}
        {route && (
          <Polyline
            positions={route}
            pathOptions={{ color: "#0b5d3b", weight: 5, opacity: 0.85 }}
          />
        )}
      </MapContainer>
    </div>
  );
}
