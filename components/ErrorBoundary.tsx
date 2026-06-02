import React from 'react';

interface ErrorBoundaryProps {
    children: React.ReactNode;
    /** Static fallback element, or a render function receiving the error and a reset callback. */
    fallback?: React.ReactNode | ((error: Error, reset: () => void) => React.ReactNode);
    /** Optional hook for external logging/telemetry. */
    onError?: (error: Error, info: React.ErrorInfo) => void;
    /** When any value in this array changes (while in an error state), the boundary auto-resets. */
    resetKeys?: unknown[];
    /** Label used to make console logs easier to trace (e.g. "Canvas", node id). */
    label?: string;
}

interface ErrorBoundaryState {
    error: Error | null;
}

const areResetKeysEqual = (a?: unknown[], b?: unknown[]): boolean => {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (!Object.is(a[i], b[i])) return false;
    }
    return true;
};

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
    // This project ships without @types/react, so React.Component's inherited members
    // resolve to `any` and aren't seen on `this`. Declare the ones we use (provided by
    // React.Component at runtime) to keep the file type-clean. Declares emit no code.
    declare props: Readonly<ErrorBoundaryProps>;
    declare setState: (state: Partial<ErrorBoundaryState>) => void;

    state: ErrorBoundaryState = { error: null };

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        const prefix = this.props.label ? `[ErrorBoundary:${this.props.label}]` : '[ErrorBoundary]';
        console.error(`${prefix} Render error caught:`, error, info?.componentStack);
        this.props.onError?.(error, info);
    }

    componentDidUpdate(prevProps: ErrorBoundaryProps) {
        if (this.state.error && !areResetKeysEqual(prevProps.resetKeys, this.props.resetKeys)) {
            this.reset();
        }
    }

    reset = () => {
        this.setState({ error: null });
    };

    render() {
        const { error } = this.state;
        if (error === null) {
            return this.props.children;
        }

        const { fallback } = this.props;
        if (typeof fallback === 'function') {
            return fallback(error, this.reset);
        }
        if (fallback !== undefined) {
            return fallback;
        }

        return (
            <div
                role="alert"
                style={{
                    padding: 16,
                    color: '#f87171',
                    fontFamily: 'sans-serif',
                    fontSize: 13,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    alignItems: 'flex-start',
                }}
            >
                <strong>Something went wrong.</strong>
                <span style={{ opacity: 0.8 }}>{error.message}</span>
                <button
                    type="button"
                    onClick={this.reset}
                    style={{
                        padding: '4px 12px',
                        borderRadius: 6,
                        border: '1px solid currentColor',
                        background: 'transparent',
                        color: 'inherit',
                        cursor: 'pointer',
                    }}
                >
                    Retry
                </button>
            </div>
        );
    }
}

export default ErrorBoundary;
