import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** Shown in place of the children once one of them has failed to draw. */
  fallback: ReactNode;
  /** The children are drawn again when any of these changes. */
  retryOn?: readonly unknown[];
}

interface State {
  failed: boolean;
  on: readonly unknown[];
}

const NOTHING: readonly unknown[] = [];

/** Keeps something that cannot be drawn from taking the whole app down with it. React only offers this to class components. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, on: NOTHING };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps({ retryOn = NOTHING }: Props, { on }: State) {
    return retryOn.length === on.length && retryOn.every((x, i) => Object.is(x, on[i])) ? null : { failed: false, on: retryOn };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
