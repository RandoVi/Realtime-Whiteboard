import type { BoardObject } from "@common/types"


type Args = {
  objects: BoardObject[]
  object: BoardObject
  beforeObjectId?: string
}


export function insertObject({
  objects,
  object,
  beforeObjectId,
}: Args) {
  if (!beforeObjectId) {
    objects.push(object)
    return
  }
  const index = objects.findIndex(existing => existing.id === beforeObjectId)
  if (index < 0) throw new Error(`Object ${beforeObjectId} does not exist`)
  objects.splice(index, 0, object)

}
