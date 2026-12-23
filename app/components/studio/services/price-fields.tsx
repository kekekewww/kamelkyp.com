/**
 * PRICING section of the service editor (brief §13–14, content-schema §2.6).
 *
 * Commission services show the active price rule read-only, with a pointer to
 * Pricing, where prices change by publishing a new price version. Other
 * services pick one of four modes; only Fixed and Starting from take a number,
 * and no field ever suggests one.
 */
import { useId, useState } from "react";
import { Link } from "react-router";
import type { Currency, PriceMode } from "../../../lib/cms/schemas/service";
import { Select, TextInput } from "../ui";
import { CURRENCY_OPTIONS, formatMoney, PRICE_MODE_OPTIONS } from "./price";

export function PriceFields({
  commissionLinked,
  commissionServiceId,
  livePrice,
  defaultMode,
  defaultAmount,
  defaultCurrency,
  errors = {},
}: {
  commissionLinked: boolean;
  /** The linked commission service; its own Pricing page when present. */
  commissionServiceId?: string | null;
  livePrice: { baseTwd: number; versionId: string } | null;
  defaultMode: PriceMode;
  defaultAmount: number | null;
  defaultCurrency: Currency | null;
  errors?: {
    priceMode?: string | null;
    priceAmount?: string | null;
    currency?: string | null;
  };
}) {
  const [mode, setMode] = useState<PriceMode>(defaultMode);
  const id = useId();

  if (commissionLinked) {
    return (
      <div className="studio-price-plate">
        <p className="studio-price-plate__label">網站上顯示的價格</p>
        {livePrice ? (
          <p className="studio-price-plate__figure">
            {`${formatMoney(livePrice.baseTwd, "TWD")} 起`}
          </p>
        ) : (
          <p className="studio-price-plate__figure studio-price-plate__figure--missing">
            沒有生效中的價格
          </p>
        )}
        <p className="studio-hint">
          {livePrice ? (
            <>
              來自價格版本 <code>{livePrice.versionId}</code>
              ，與委託表單報價使用的規則相同。
            </>
          ) : (
            "發布價格版本後，訪客才能開始委託。"
          )}
        </p>
        <Link
          className="studio-link"
          to={
            commissionServiceId
              ? `/studio/services/pricing/${commissionServiceId}`
              : "/studio/services/pricing"
          }
        >
          到「價格」頁修改
        </Link>
      </div>
    );
  }

  const priced = mode === "fixed" || mode === "starting_from";
  const describedBy = `${id}-mode-hint`;
  return (
    <div className="studio-price">
      <fieldset className="studio-price__modes" aria-describedby={describedBy}>
        <legend className="studio-field__label">
          定價方式
          <span className="studio-field__required">發布前必填</span>
        </legend>
        {PRICE_MODE_OPTIONS.map((option) => (
          <label className="studio-price__mode" key={option.value}>
            <input
              type="radio"
              name="priceMode"
              value={option.value}
              checked={mode === option.value}
              onChange={() => setMode(option.value)}
            />
            <span className="studio-price__mode-name">{option.label}</span>
            <span className="studio-price__mode-text">
              {option.description}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="studio-hint" id={describedBy}>
        不一定要填數字。沒有確定的價格時，請選擇「客製報價」或「聯絡洽詢」。
      </p>
      {errors.priceMode ? (
        <p className="studio-field__error" role="alert">
          {errors.priceMode}
        </p>
      ) : null}
      {priced ? (
        <div className="studio-price__amount">
          <TextInput
            name="priceAmount:number"
            label={mode === "fixed" ? "價格" : "起價"}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            defaultValue={defaultAmount ?? ""}
            hint="以整數貨幣單位填寫，須由你確認。"
            required
            error={errors.priceAmount}
          />
          <Select
            name="currency"
            label="幣別"
            placeholder="選擇…"
            defaultValue={defaultCurrency ?? ""}
            options={CURRENCY_OPTIONS}
            required
            error={errors.currency}
          />
        </div>
      ) : null}
    </div>
  );
}
