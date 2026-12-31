import { CheckCircleIcon } from "@solar-icons/react/bold/check-circle";
import { CloseCircleIcon } from "@solar-icons/react/bold/close-circle";
import { MinusCircleIcon } from "@solar-icons/react/bold/minus-circle";

import { compare, compareProducts } from "../compare.ts";
import type { CompareProduct, CompareSupport } from "../compare.ts";
import { N8nIcon, ZapierIcon } from "../components/brand-icons.tsx";
import { ChainosMark } from "./chainos-mark.tsx";

const marks = {
  chainos: <ChainosMark />,
  n8n: <N8nIcon size={24} />,
  zapier: <ZapierIcon size={24} />,
};

const supportIcons = {
  yes: { Icon: CheckCircleIcon, tone: "text-ok" },
  partial: { Icon: MinusCircleIcon, tone: "text-warn" },
  no: { Icon: CloseCircleIcon, tone: "text-faint" },
};

const supportLabels = Object.fromEntries(compare.legend.map((item) => [item.support, item.label]));

const stickyCell =
  "bg-page sticky left-0 z-10 w-[120px] text-left sm:w-[180px] lg:w-[260px] max-lg:shadow-[0.5px_0_0_var(--color-line)]";

const divider = "border-line border-t-[0.5px]";

function columnTone(product: CompareProduct) {
  return product === "chainos" ? "bg-canvas" : "";
}

function SupportIcon({ support }: { support: CompareSupport }) {
  const { Icon, tone } = supportIcons[support];
  return <Icon size={18} aria-hidden="true" className={`shrink-0 ${tone}`} />;
}

export function CompareLegend() {
  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-2">
      {compare.legend.map((item) => (
        <li key={item.support} className="text-muted flex items-center gap-2 text-[13px]/5">
          <SupportIcon support={item.support} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function CompareTable() {
  return (
    <div
      role="region"
      aria-label={compare.caption}
      tabIndex={0}
      className="bg-page relative overflow-x-auto rounded-[14px] shadow-[0_0_0_0.5px_var(--color-line)]"
    >
      <table className="w-full min-w-[480px] table-fixed border-separate border-spacing-0 text-left text-[14px]/6 sm:min-w-[720px]">
        <caption className="sr-only">{compare.caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${stickyCell} px-3 sm:px-6`}>
              <span className="sr-only">{compare.featureLabel}</span>
            </th>
            {compareProducts.map((product) => (
              <th
                key={product.id}
                scope="col"
                className={`px-3 py-5 text-[15px]/6 font-medium tracking-[-0.01em] sm:px-6 ${columnTone(product.id)}`}
              >
                <span className="flex items-center gap-2 sm:gap-2.5">
                  {marks[product.id]}
                  {product.name}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {compare.groups.map((group) => (
          <tbody key={group.title}>
            <tr>
              <th
                scope="rowgroup"
                className={`${stickyCell} ${divider} px-3 pt-8 pb-3 text-[15px]/6 font-medium tracking-[-0.01em] sm:px-6`}
              >
                {group.title}
              </th>
              {compareProducts.map((product) => (
                <td key={product.id} className={`${divider} ${columnTone(product.id)}`} />
              ))}
            </tr>
            {group.rows.map((row) => (
              <tr key={row.feature}>
                <th
                  scope="row"
                  className={`${stickyCell} ${divider} text-soft px-3 py-3.5 align-top font-normal sm:px-6`}
                >
                  {row.feature}
                </th>
                {compareProducts.map((product) => {
                  const cell = row[product.id];
                  return (
                    <td
                      key={product.id}
                      className={`${divider} px-3 py-3.5 align-top sm:px-6 ${columnTone(product.id)}`}
                    >
                      <span className="flex gap-x-2.5 max-sm:flex-col">
                        <span className="flex h-6 items-center">
                          <SupportIcon support={cell.support} />
                          <span className="sr-only">{supportLabels[cell.support]}</span>
                        </span>
                        {cell.note ? (
                          <span className="text-muted py-0.5 text-[13px]/5">{cell.note}</span>
                        ) : null}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
