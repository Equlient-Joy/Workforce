import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

export function useRecordSelection(param: string) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const selected = params.get(param) || "";
  const openedHere = location.state?.recordParam === param;

  function select(value: string) {
    if (value === selected) return;
    if (!value && openedHere) {
      navigate(-1);
      return;
    }

    const next = new URLSearchParams(params);
    if (value) next.set(param, value);
    else next.delete(param);
    setParams(next, {
      replace: Boolean(selected),
      state: value && (!selected || openedHere) ? { recordParam: param } : null,
      preventScrollReset: true,
    });
  }

  return { selected, select };
}
