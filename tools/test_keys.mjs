// Fixed throwaway test wallets (never funded, never used outside the local checks).
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import * as ecc from '@bitcoinerlab/secp256k1';
import { privateKeyToAccount } from 'viem/accounts';
import { ed25519 } from '@noble/curves/ed25519.js';
import bs58 from 'bs58';
import { Signer } from 'bip322-js';
bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);

export function testWallets(n = 1) {
  const fill = b => Buffer.alloc(32, b + n * 16);
  const kp = ECPair.fromPrivateKey(fill(3));
  const btcAddr = bitcoin.payments.p2tr({ internalPubkey: Buffer.from(kp.publicKey.subarray(1, 33)) }).address;
  const wif = kp.toWIF();
  const eth = privateKeyToAccount('0x' + fill(1).toString('hex'));
  const solPriv = new Uint8Array(fill(2));
  const solAddr = bs58.encode(ed25519.getPublicKey(solPriv));
  return {
    bitcoin: { address: btcAddr, sign: msg => Signer.sign(wif, btcAddr, msg) },
    ethereum: { address: eth.address, sign: hexMsg => eth.signMessage({ message: { raw: hexMsg } }) },
    solana: { address: solAddr, sign: bytes => Array.from(ed25519.sign(Uint8Array.from(bytes), solPriv)) },
  };
}
