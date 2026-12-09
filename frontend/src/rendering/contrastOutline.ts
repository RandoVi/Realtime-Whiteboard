// Choose an outline that contrasts with the ink itself. The ink remains the
// object's own color; the outline makes it visible over either board or shape.
export function contrastOutline(color: string): string {
  const hex = color.trim().replace(/^#/, "");
  const expanded = hex.length === 3
    ? [...hex].map(character => character + character).join("")
    : hex;
  const rgb = color.match(/^rgba?\(\s*(\d{1,3})[ ,]+(\d{1,3})[ ,]+(\d{1,3})/i);
  const values = /^[\da-f]{6}$/i.test(expanded)
    ? [0, 2, 4].map(index => parseInt(expanded.slice(index, index + 2), 16))
    : rgb?.slice(1, 4).map(Number);
  if (!values) return "#FFFFFF";

  const channels = values.map(value => {
    const channel = Math.min(255, value) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? "#111827" : "#FFFFFF";
}
