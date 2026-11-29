import { format } from "date-fns";
import { parseDate } from "@/lib/finance/formatters";

const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Cents as whole dollars ("$1,450"), for dense tables and chart axes */
export const wholeDollars = (cents: number) => whole.format(Math.round(cents / 100));

/** "$12k" / "$950" for a chart axis, from cents */
export function axisDollars(cents: number): string {
  const dollars = cents / 100;
  return Math.abs(dollars) >= 1000 ? `${dollars < 0 ? "-" : ""}$${(Math.abs(dollars) / 1000).toFixed(Math.abs(dollars) >= 10000 ? 0 : 1)}k` : whole.format(dollars);
}

/** "Jan" … "Dec" from yyyy-MM */
export const monthShort = (month: string) => format(parseDate(`${month}-01`), "MMM");

export const dayLabel = (date: string) => format(parseDate(date), "d MMM yyyy");
