import { useEffect } from "react";
import {
  useGetMechanicMeQuery,
  useMechanicHeartbeatMutation,
  useUpdateLocationMutation,
} from "../app/api";
import { roundGpsCoord } from "../lib/maps";

const EVERY_MS = 2 * 60_000;

/** Never opens the browser's permission question; that belongs to the "Update GPS" button. */
async function gpsAlreadyAllowed(): Promise<boolean> {
  try {
    const answer = await navigator.permissions.query({ name: "geolocation" });
    return answer.state === "granted";
  } catch {
    return false;
  }
}

/** While an online mechanic has the app open, tell the server so customers can find them. */
export function useMechanicPresence(isMechanic: boolean) {
  const { data: profile } = useGetMechanicMeQuery(undefined, { skip: !isMechanic });
  const [heartbeat] = useMechanicHeartbeatMutation();
  const [updateLocation] = useUpdateLocationMutation();
  const online = isMechanic && Boolean(profile?.is_online);

  useEffect(() => {
    if (!online) return;
    const beat = async () => {
      if (!(await gpsAlreadyAllowed())) {
        heartbeat();
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          updateLocation({
            latitude: roundGpsCoord(pos.coords.latitude),
            longitude: roundGpsCoord(pos.coords.longitude),
          }),
        () => heartbeat(),
        { timeout: 20_000, maximumAge: 60_000 },
      );
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") beat();
    };
    beat();
    const timer = setInterval(beat, EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [online, heartbeat, updateLocation]);
}
