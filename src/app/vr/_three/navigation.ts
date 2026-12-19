import { GD_HALLS } from "@/render/contracts/gdHall";

/** One slot per part. Both ends wrap in the same direction as the index. */
export function slot(index: number) {
  return ((index % GD_HALLS.length) + GD_HALLS.length) % GD_HALLS.length;
}

/** A grade jump always lands on its first part. */
export function jump(index: number, direction: number) {
  let i = index;
  do i = slot(i + direction);
  while (GD_HALLS[i].grade === GD_HALLS[index].grade);
  return GD_HALLS.findIndex((h) => h.grade === GD_HALLS[i].grade);
}
