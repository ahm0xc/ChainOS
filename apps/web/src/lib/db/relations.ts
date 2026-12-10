import { defineRelations } from 'drizzle-orm/relations'
import * as schema from './schema.ts'

export const relations = defineRelations(schema, (r) => ({
  todosTable: {},
}))
