export function Avatar({
  initials,
  src,
  small = false,
}: {
  initials: string;
  src?: string;
  small?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`avatar ${small ? "avatar-small" : ""}`}
    >
      {src ? <img src={src} alt="" /> : initials}
    </span>
  );
}

export function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/);
  return (
    parts.length > 1
      ? parts[0][0] + parts[parts.length - 1][0]
      : name.slice(0, 2)
  ).toUpperCase();
}
