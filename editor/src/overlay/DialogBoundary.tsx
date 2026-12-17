// A dialog that breaks (a bug in it) closes with a message, rather than
// taking the whole editor down with it: React unmounts everything above an
// error nothing catches.
import { Component, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { portalRoot } from "../host/portal";

export class DialogBoundary extends Component<{ name: string; onClose?(): void; children: ReactNode }, { error?: string }> {
  state: { error?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown) {
    console.error(`duet: ${this.props.name} broke:`, error);
  }

  render() {
    if (this.state.error === undefined) return this.props.children;
    return createPortal(
      <div className="duet-dialog-broke" role="alert">
        <span>
          {this.props.name} hit a problem and closed: {this.state.error}
        </span>
        <button
          type="button"
          onClick={() => {
            this.setState({ error: undefined });
            this.props.onClose?.();
          }}
        >
          OK
        </button>
      </div>,
      portalRoot(),
    );
  }
}
