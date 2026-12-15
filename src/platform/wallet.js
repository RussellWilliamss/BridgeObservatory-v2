import convert from 'xpub-converter';
import { createHash } from 'node:crypto';

const publicPrefixes = ['xpub', 'ypub', 'zpub', 'Ypub', 'Zpub', 'tpub', 'upub', 'vpub', 'Upub', 'Vpub'];

export function inspectWallets(wallets = []) {
  return wallets.map((wallet, index) => {
    try {
      if (!publicPrefixes.includes(wallet.extendedPublicKey?.slice(0, 4))) throw new Error('Unsupported public key.');
      const prefix = wallet.extendedPublicKey.slice(0, 4);
      const mainnet = ['xpub', 'ypub', 'zpub', 'Ypub', 'Zpub'].includes(prefix);
      const canonical = convert(wallet.extendedPublicKey, mainnet ? 'xpub' : 'tpub');
      if (convert(canonical, prefix) !== wallet.extendedPublicKey) throw new Error('Round trip failed.');
      return { index, status: 'passed', network: mainnet ? 'bitcoin-mainnet' : 'bitcoin-testnet', prefix,
        publicKeyFingerprint: createHash('sha256').update(canonical).digest('hex').slice(0, 16) };
    } catch {
      return { index, status: 'failed', issue: 'Invalid or unsupported extended public key.' };
    }
  });
}
