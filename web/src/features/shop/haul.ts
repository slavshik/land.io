/** Most icons a kind sends to the wallet; past that each carries several. */
export const MAX_FLIGHTS = 14;

/** `amount` split over at most `MAX_FLIGHTS` flights, as even as can be. */
export function flightShares(amount: number): number[] {
    const n = Math.min(Math.max(0, Math.floor(amount)), MAX_FLIGHTS);
    return Array.from({ length: n }, (_, i) => Math.floor((amount * (i + 1)) / n) - Math.floor((amount * i) / n));
}
