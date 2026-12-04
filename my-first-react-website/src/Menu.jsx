import { useEffect, useState } from "react";
import { getMenu } from "../api";

export default function Menu() {
  const [menu, setMenu] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    getMenu()
      .then(setMenu)
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <p>Failed to load menu: {error}</p>;

  return (
    <ul>
      {menu.map((item) => (
        <li key={item.id}>{item.name}</li>
      ))}
    </ul>
  );
}
