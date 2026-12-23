/** A date as it is written on customer paper: "December 23, 2026". */
export const longDate = (date: Date) => date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
