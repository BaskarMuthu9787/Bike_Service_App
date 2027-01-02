import { useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { FollowBoxSize, WheelZoomAfterTouch } from "./LocationMap";
import { pinShifts } from "../lib/mapPins";

export interface MechanicPin {
  id: number;
  name: string;
  /** Rating and finished jobs, in one line. */
  summary: string;
  lat: number;
  lng: number;
}

const PIN = { width: 34, height: 44 };

function shopIcon(selected: boolean, shift: number) {
  const scale = selected ? 1.25 : 1;
  const width = PIN.width * scale;
  const height = PIN.height * scale;
  return L.divIcon({
    className: "shop-pin",
    iconSize: [width, height],
    iconAnchor: [width / 2 - shift, height],
    html: `<svg viewBox="0 0 34 44" width="${width}" height="${height}" aria-hidden="true">
      <path d="M17 43C17 43 32 26.5 32 16.5A15 15 0 0 0 2 16.5C2 26.5 17 43 17 43Z" fill="#1d5fd1" stroke="${selected ? "#ffc61a" : "#fff"}" stroke-width="${selected ? 3 : 2}"/>
      <path d="M9 10h16l1.5 5a2.6 2.6 0 0 1-5 .6 2.7 2.7 0 0 1-4.5 0 2.7 2.7 0 0 1-4.5 0 2.6 2.6 0 0 1-5-.6zM10 19.5h14V25H10z" fill="#fff"/>
    </svg>`,
  });
}

const youIcon = L.divIcon({ className: "you-dot", iconSize: [18, 18], iconAnchor: [9, 9], html: "" });

/** One shop sits in the middle. Several shops are all kept in view. A chosen shop moves to the middle. */
function KeepShopsInView({
  pins,
  selected,
  fallback,
}: {
  pins: MechanicPin[];
  selected?: MechanicPin;
  fallback: [number, number];
}) {
  const map = useMap();
  // Only the places matter: a refresh with the same shops must not undo the person's own dragging.
  const places = selected
    ? JSON.stringify([[selected.lat, selected.lng]])
    : JSON.stringify(pins.length ? pins.map((p) => [p.lat, p.lng]) : [fallback]);

  useEffect(() => {
    const points = JSON.parse(places) as [number, number][];
    // The details below the map change its height, so measure it first.
    // No sliding: a move still running while the size changes would stop off-centre.
    const frame = requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
      if (points.length === 1) {
        map.setView(points[0], Math.max(map.getZoom(), 13), { animate: false });
        return;
      }
      // Extra room on top, because a pin is drawn upwards from its point.
      map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [40, 60],
        paddingBottomRight: [40, 24],
        maxZoom: 15,
        animate: false,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [map, places]);
  return null;
}

export default function MechanicsMap({
  center,
  you,
  pins,
  selectedId,
  onSelect,
  youText = "You are here",
  pinText = "See reviews",
}: {
  center: [number, number];
  /** The customer's saved place, if there is one. */
  you?: [number, number];
  pins: MechanicPin[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  youText?: string;
  /** The link under a pin's name. */
  pinText?: string;
}) {
  const [pointedId, setPointedId] = useState<number | null>(null);
  const pointed = pins.find((p) => p.id === pointedId && p.id !== selectedId);
  const shifts = useMemo(() => pinShifts(pins, PIN.width), [pins]);
  const choose = (id: number) => {
    setPointedId(null); // the details below the map take over from the pop-up
    onSelect(id);
  };

  return (
    <MapContainer center={center} zoom={13} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FollowBoxSize />
      <WheelZoomAfterTouch />
      <KeepShopsInView pins={pins} selected={pins.find((p) => p.id === selectedId)} fallback={center} />
      {you && (
        <Marker position={you} icon={youIcon} keyboard={false}>
          <Popup>{youText}</Popup>
        </Marker>
      )}
      {pins.map((p) => (
        <Marker
          key={p.id}
          position={[p.lat, p.lng]}
          icon={shopIcon(p.id === selectedId, shifts.get(p.id) ?? 0)}
          zIndexOffset={p.id === selectedId ? 1000 : 0}
          keyboard={false}
          eventHandlers={{
            mouseover: () => setPointedId(p.id),
            click: () => choose(p.id),
          }}
        />
      ))}
      {pointed && (
        <Popup
          key={pointed.id}
          position={[pointed.lat, pointed.lng]}
          offset={[shifts.get(pointed.id) ?? 0, -PIN.height + 6]}
          closeButton={false}
          eventHandlers={{ remove: () => setPointedId((id) => (id === pointed.id ? null : id)) }}
        >
          <button type="button" className="shop-name" onClick={() => choose(pointed.id)}>
            <strong>{pointed.name}</strong>
            <span>{pointed.summary}</span>
            <u>{pinText}</u>
          </button>
        </Popup>
      )}
    </MapContainer>
  );
}
