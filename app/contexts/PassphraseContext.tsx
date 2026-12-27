import React, { createContext, useContext, useState } from 'react';
import { useStored } from '../hooks/useStored';
import { reseal } from '../utils/database';
import { isOlderCheck, passphraseCheck, verifyPassphrase } from '../utils/encryption';
import { enter } from '../utils/vault';

/** The passphrase of the history and the secret values. It is only kept while the page is open. */
function usePassphraseState() {
  // Text that recognizes the passphrase, or null when none is set
  const check = useStored<string | null>('passphraseHash', null);
  const [entered, setEntered] = useState<{ passphrase: string; check: string } | null>(null);

  const keep = async (passphrase: string, check: string) => {
    await reseal({ passphrase, check });
    setEntered({ passphrase, check });
  };
  const setPassphrase = async (passphrase: string) => keep(passphrase, await passphraseCheck(passphrase));
  return {
    isLoading: check.isLoading,
    isPassphraseSet: !!check.value,
    // When another page sets, changes or removes the passphrase, the one entered here no longer counts
    currentPassphrase: check.value && entered?.check === check.value ? entered.passphrase : null,
    setPassphrase,
    clearPassphrase: () => reseal(null),
    validatePassphrase: async (passphrase: string): Promise<boolean> => {
      if (!check.value) return true;
      const isRight = await verifyPassphrase(passphrase, check.value);
      if (isRight) enter({ passphrase, check: check.value });
      return isRight;
    },
    /** Keeps a passphrase that was validated, to read the history and secret values. Says whether they were encrypted in an older way. */
    unlock: async (passphrase: string): Promise<boolean> => {
      const isOlder = !!check.value && isOlderCheck(check.value);
      await (isOlder ? setPassphrase(passphrase) : keep(passphrase, check.value!));
      return isOlder;
    },
  };
}

const PassphraseContext = createContext<ReturnType<typeof usePassphraseState> | null>(null);

export function PassphraseProvider({ children }: { children: React.ReactNode }) {
  return <PassphraseContext.Provider value={usePassphraseState()}>{children}</PassphraseContext.Provider>;
}

export function usePassphrase() {
  const context = useContext(PassphraseContext);
  if (!context) throw new Error('usePassphrase must be used within PassphraseProvider');
  return context;
}
