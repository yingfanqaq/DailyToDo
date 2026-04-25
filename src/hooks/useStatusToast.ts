import {useCallback, useState} from 'react';

/** A hook that manages transient status messages and error messages. */
export function useStatusToast() {
    const [status, setStatus]       = useState('');
    const [statusKey, setStatusKey] = useState(0);
    const [error, setError]         = useState<string|null>(null);

    const showStatus = useCallback((message: string) => {
        setStatus(message);
        setStatusKey((k) => k + 1);
    }, []);

    const clearError = useCallback(() => setError(null), []);

    return {status, statusKey, error, setError, showStatus, clearError};
}
