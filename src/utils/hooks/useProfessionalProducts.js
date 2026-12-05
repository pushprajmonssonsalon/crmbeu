import { useCallback, useEffect, useState } from "react";
import { postApiData } from "../services";
import { isProfessionalProduct } from "../productConsumption";

export default function useProfessionalProducts() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const collected = [];
    const loadPage = (page) => postApiData(
      `inventory/getSalonProducts?type=Professional&page=${page}&limit=100`,
      { type: "Professional" },
      (response) => {
        if (cancelled) return;
        collected.push(...(response?.products || []).map((entry) => entry.products).filter(isProfessionalProduct));
        if (page < Number(response?.totalPages || 1)) return loadPage(page + 1);
        setProducts(collected);
        setLoading(false);
      },
      () => {
        if (cancelled) return;
        setError("Could not load professional products.");
        setLoading(false);
      }
    );
    loadPage(1);
    return () => { cancelled = true; };
  }, [version]);

  return { products, loading, error, refresh };
}
