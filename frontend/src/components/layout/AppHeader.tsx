import { useEffect, useState } from "react";
import { LogOut, UserRound } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { useProfilePhoto } from "../../hooks/useProfilePhoto";
import { useDemo } from "../../contexts/DemoContext";
import { Brand } from "./Header";
import { StatusBadge } from "../ui/StatusBadge";
import { Avatar, initialsFor } from "../ui/Avatar";
import type { CallSocketStatus } from "../../types/realtime";

export function AppHeader({
  call = false,
  callName,
  participantCount,
  realtimeStatus = "stopped",
}: {
  call?: boolean;
  callName?: string;
  participantCount?: number;
  realtimeStatus?: CallSocketStatus;
}) {
  const { user, token, logout } = useAuth();
  const { reset } = useDemo();
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingLogout, setPendingLogout] = useState(false);
  const name = user?.name ?? "Usuário";
  const photo = useProfilePhoto(call ? null : token, user?.profile_photo_key);

  useEffect(() => {
    if (pendingLogout && location.pathname === "/") {
      logout();
      reset();
      setPendingLogout(false);
    }
  }, [pendingLogout, location.pathname, logout, reset]);

  return (
    <header className="app-header">
      <div className="container header-inner">
        <Brand to="/home" />
        {call && (
          <span className="room-heading">
            {callName ?? "Reunião"}{" "}
            {participantCount !== undefined && (
              <span className="muted">
                / {String(participantCount).padStart(2, "0")}
              </span>
            )}
          </span>
        )}
        <div className="header-account">
          {call ? (
            <StatusBadge>
              {realtimeStatus === "joined"
                ? "conectado"
                : realtimeStatus === "connecting" ||
                    realtimeStatus === "reconnecting"
                  ? "reconectando"
                  : "indisponível"}
            </StatusBadge>
          ) : (
            <>
              <span className="account-name">{name}</span>
              <Avatar initials={initialsFor(name)} src={photo ?? undefined} small />
              <Link className="icon-button" to="/account/password" aria-label="Conta" title="Conta"><UserRound size={18} /></Link>
              <button
                className="icon-button"
                aria-label="Sair"
                title="Sair"
                onClick={() => {
                  navigate("/", { replace: true });
                  setPendingLogout(true);
                }}
              >
                <LogOut size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
