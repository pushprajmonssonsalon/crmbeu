import { useCallback, useEffect, useState } from "react";
import { postApiData } from "../services";

export default function useRetailProducts() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    let active = true;
    const collected = [];
    setLoading(true); setError("");
    const page = index => postApiData(`inventory/getSalonProducts?page=${index}&limit=100`, { type: "Retail" }, response => {
      if (!active) return;
      collected.push(...(response?.products || []).map(entry => entry.products).filter(product => product?.type === "Retail"));
      if (index < Number(response?.totalPages || 1)) return page(index + 1);
      setProducts(collected); setLoading(false);
    }, () => {
      if (!active) return;
      setProducts([]); setError("Could not load Retail stock. Refresh the products and try again."); setLoading(false);
    });
    page(1);
    return () => { active = false; };
  }, [version]);
  return { products, loading, error, refresh };
}
