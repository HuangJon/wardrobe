// FORM's connector: an MCP server for Claude (and other assistants), running as the signed-in
// person. Supabase Auth signs them in (OAuth 2.1); every query goes through their own row rules.
// The tools live in ../_shared/form/connector.js, which is tested against Postgres in Node.
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@2.4.0'
import { pipeline } from 'npm:@supabase/middleware@1.0.0'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1.10.0'
import { z } from 'npm:zod@4.6.7'
// @ts-ignore plain JavaScript shared with the app
import { TOOLS, INSTRUCTIONS } from '../_shared/form/connector.js'

const TABLES = new Set(['garments', 'measurements', 'alterations', 'assets', 'garment_assets', 'outfits', 'outfit_items', 'wear_events', 'wear_event_garments', 'observations', 'activity'])
const PAGE = 1000

// deno-lint-ignore no-explicit-any
function storeFor(supabase: any) {
  return {
    async load(tables: string[]) {
      const out: Record<string, unknown[]> = {}
      for (const t of tables) {
        if (!TABLES.has(t)) throw new Error(`unknown table ${t}`)
        const rows: unknown[] = []
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await supabase.from(t).select('*').range(from, from + PAGE - 1)
          if (error) throw new Error(error.message)
          rows.push(...data)
          if (data.length < PAGE) break
        }
        out[t] = rows
      }
      return out
    },
    async apply(writes: unknown) {
      const { error } = await supabase.rpc('apply_writes', { writes })
      if (error) throw new Error(error.code === 'P0001' ? 'Something changed in the app since it was read. Read it again, then retry.' : error.message)
    },
    async image(key: string) {
      const { data, error } = await supabase.storage.from('photos').download(key)
      if (error) throw new Error('That photo could not be read.')
      return new Uint8Array(await data.arrayBuffer())
    },
  }
}

Deno.serve(
  pipeline(
    [withOAuthProtectedResource(), withSupabase({ auth: 'user' })],
    // deno-lint-ignore no-explicit-any
    async (req: Request, { supabase }: any) => {
      const store = storeFor(supabase)
      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: 'FORM wardrobe', version: '1.0.0' }, { instructions: INSTRUCTIONS })
        for (const t of TOOLS) {
          server.registerTool(
            t.name,
            { description: t.description, inputSchema: t.input(z), annotations: { readOnlyHint: t.readOnly, destructiveHint: Boolean(t.destructive), openWorldHint: false } },
            // deno-lint-ignore no-explicit-any
            async (args: any): Promise<any> => {
              try { return await t.run(args, store) } catch (e) {
                return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : 'Something went wrong.' }] }
              }
            },
          )
        }
        return server
      })
      return handler.fetch(req)
    },
  ),
)
