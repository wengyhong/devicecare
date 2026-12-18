import { RefreshButton } from './ui/refresh-button';
import { Component } from 'react';
import type { ReactNode } from 'react';

// A failed page download must leave navigation and sign-out usable.
export class ScreenErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <section className="system-card" aria-label="Screen unavailable">
          <h2>Unable to open this screen</h2>
          <p role="alert">
            Please reload the screen, or use navigation to continue elsewhere.
          </p>
          <RefreshButton
            label="Reload screen"
            onClick={() => window.location.reload()}
          />
        </section>
      );
    }
    return this.props.children;
  }
}
