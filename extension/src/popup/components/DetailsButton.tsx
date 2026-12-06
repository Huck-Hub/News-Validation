import type { ValidationResponse } from "../../types";
import { extApi } from "../../util/browserApi";

const STORAGE_PREFIX = "newsguard:validation:";
const LATEST_STORAGE_KEY = "newsguard:latest-validation";

type InputProps = {
  status: string;
  result: ValidationResponse | null;
};

const DetailsButton = ({ status, result }: InputProps) => {
  const handleClick = async () => {
    if (!result) return;

    const id = crypto.randomUUID();
    const key = `${STORAGE_PREFIX}${id}`;

    await extApi.storage.local.set({
      [key]: result,
      [LATEST_STORAGE_KEY]: result,
    });

    extApi.tabs.create({
      url: extApi.runtime.getURL(`details.html?id=${id}`),
    });
  };

  return (
    <button disabled={status !== "result" || !result} onClick={handleClick} className="detail-but">
      See details
    </button>
  );
};

export default DetailsButton;
