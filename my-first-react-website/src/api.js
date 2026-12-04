export const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:7001";

export async function getMenu() {
  const res = await fetch(`${API_URL}/api/menu`);
  if (!res.ok) {
    throw new Error(`HTTP error ${res.status}`);
  }
  return res.json();
}
