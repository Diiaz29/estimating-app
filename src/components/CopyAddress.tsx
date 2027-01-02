import CopyButton from './CopyButton'

export default function CopyAddress({ address }: { address: string | null | undefined }) {
  return <div className="copy-address-control">
    <CopyButton text={address?.trim() ?? ''} label="Copy address" disabled={!address?.trim()} done="Address copied" failed="Could not copy. Select the address and copy it manually." />
  </div>
}
