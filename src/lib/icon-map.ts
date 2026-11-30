import { createElement } from "react";
import {
  Banknote,
  Receipt,
  Repeat,
  Car,
  ShoppingCart,
  CreditCard,
  Gamepad2,
  UtensilsCrossed,
  HeartPulse,
  ArrowLeftRight,
  MoreHorizontal,
  Globe,
  Server,
  Monitor,
  Code,
  BookOpen,
  Wrench,
  Tv,
  Cpu,
  Database,
  Link2,
  Music,
  Film,
  Heart,
  Star,
  Gift,
  Landmark,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

const iconMap: Record<string, LucideIcon> = {
  Banknote,
  Receipt,
  Repeat,
  Car,
  ShoppingCart,
  CreditCard,
  Gamepad2,
  UtensilsCrossed,
  HeartPulse,
  ArrowLeftRight,
  MoreHorizontal,
  Globe,
  Server,
  Monitor,
  Code,
  BookOpen,
  Wrench,
  Tv,
  Cpu,
  Database,
  Link2,
  Music,
  Film,
  Heart,
  Star,
  Gift,
  Landmark,
};

export function getIcon(name: string): LucideIcon {
  return iconMap[name] ?? MoreHorizontal;
}

/** An icon by name, for rendering: looking one up inside a component's render trips the lint rule against components made during render */
export function NamedIcon({ name, ...props }: { name: string } & LucideProps) {
  return createElement(getIcon(name), props);
}

export default iconMap;
