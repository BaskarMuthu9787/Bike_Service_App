import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useAppDispatch } from "../../hooks/redux";
import type { ServiceVertical } from "../../types";
import { setVertical } from "./verticalSlice";

export default function VerticalLayout({ vertical }: { vertical: ServiceVertical }) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    dispatch(setVertical(vertical));
  }, [dispatch, vertical]);

  return <Outlet context={{ vertical }} />;
}