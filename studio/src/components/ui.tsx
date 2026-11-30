import type { ReactNode } from "react";

export type ButtonProps = {
  children: ReactNode;
  to?: string;
  href?: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  disabled?: boolean;
  className?: string;
};

export { Container } from "./ui/Container";
export { Arrow } from "./ui/Arrow";
export { LogoMark } from "./ui/LogoMark";
export { Wordmark } from "./ui/Wordmark";
export { BackArrow } from "./ui/BackArrow";
export { BackLink } from "./ui/BackLink";
export { Button } from "./ui/Button";
export { PageHeader } from "./ui/PageHeader";
export { Panel } from "./ui/Panel";
export { Card } from "./ui/Card";
export { Eyebrow } from "./ui/Eyebrow";
export { Reveal } from "./ui/Reveal";
export { DocSection } from "./ui/DocSection";
export { Dot } from "./ui/Dot";
export { Toaster } from "./ui/Toaster";
export { Modal } from "./ui/Modal";
export { Field } from "./ui/Field";
export { ThemeToggle } from "./ui/ThemeToggle";
export { AudienceToggle } from "./ui/AudienceToggle";

export { LOGO_VIEWBOX, LOGO_BODY, LOGO_HEAD, LOGO_FOLD, LOGO_BACK, fieldInputClass, fieldOkClass, fieldErrorClass, fieldLabelClass } from "../constants/ui/index";
