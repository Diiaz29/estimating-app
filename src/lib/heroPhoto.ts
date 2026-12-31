import day1 from '../photos/day-1.webp'
import day2 from '../photos/day-2.webp'
import day3 from '../photos/day-3.webp'
import day4 from '../photos/day-4.webp'
import night from '../photos/night-1.webp'

const DAY = [day1, day2, day4, day3]

/** Finished work from the company's own website, the same one each time for a project. */
export function heroPhotos(id: string) {
  const n = [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0)
  return { day: DAY[n % DAY.length], night }
}
