import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { backLinkClass } from "../../constants/ui-classes/index";
import { BackArrow } from "./BackArrow";

export function BackLink({
  children,
  to,
  onClick,
  className = '',
}: {
  children: ReactNode;
  to?: string;
  onClick?: () => void;
  className?: string;
}) {
  const cls = `${backLinkClass} ${className}`;
  return to ? (
    <Link to={to} className={cls}>
      <BackArrow />
      {children}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      <BackArrow />
      {children}
    </button>
  );
}
