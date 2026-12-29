# Orchesprig

Orchesprig is a local prototype of an AI workflow builder and management console. Version **0.2.0** runs on Node.js and stores workflows, articles, database registrations and run history in SQLite. The default workflow works offline without credentials.

## Run locally

Use Node.js 24.12.0 or newer. From the repository root, run

```sh
node server.js
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317). Keep the terminal running. Stop with **Ctrl+C**. No package installation, build, CDN, or external service is required. Node 24 may print an experimental warning for its built-in `node:sqlite` module.

If the port is occupied, choose another in the terminal before starting. For example, in PowerShell, run `$env:PORT = "4320"` followed by `node server.js` and open [http://127.0.0.1:4320](http://127.0.0.1:4320).

## Try a real run

1. Open **Customer Support Agent** and select **Run workflow**. Expand the steps in **Run details** to see their inputs, outputs, timing and sources. The default answer comes from a sample article about resetting a password.
2. Open **Chat Input**, enter “How do I invite a teammate?” and select **Apply changes**. Run again. A different article should appear. The sample articles describe a fictional product.
3. Select **+** between the agent and output, insert **Text Transform**, choose **Uppercase** and apply. Run again to see the transformed answer. **Run history** keeps the earlier responses.
4. In **Integrations → Manage articles**, add a title and plain text to *Support articles*. Ask about a distinctive word in the title. The next run searches the updated collection.
5. Open the workflow name menu or **Dashboard → New workflow**. Choose **Order Lookup** to try a parameterized SQLite query. Sample IDs are `ORD-1042`, `ORD-1043` and `ORD-1044`. Choose **Empty canvas** to start from scratch.

Edits save automatically after applying node settings, moving nodes or changing connections. Running with an open inspector applies its settings. The workflow menu also offers rename, duplicate and delete. Deleting a workflow removes its stored runs. Undo and redo apply to graph edits in the current browser session.

### Build a graph

- Drag a library item onto the highlighted workspace and release to add it. A click or tap alone leaves the graph unchanged. Press **Esc** or release outside the workspace to cancel. Keyboard users can focus a library item and press **Enter** for automatic placement.
- On touchscreens, drag the grip to the right out of the library drawer. The **Steps** view places the node automatically. The **Canvas** view uses the drop position. Open a card to configure it. Drag the card on the canvas to move it. Use the **…** menu to duplicate or remove a node.
- Drag between ports or select two compatible ports. A receiving node’s settings also offer a connection picker for empty inputs. Click a line or use the settings panel to disconnect it. Each input accepts one source. Outputs can feed several steps.
- Pan by dragging the background, zoom with the wheel or toolbar, and press **F** to fit. Use **/** to search nodes, **Ctrl+Enter** to run and **Ctrl+Z** to undo. **Help & shortcuts** lists more controls.
- On narrow screens use **Nodes** to open the library. The **Steps** layout groups an agent’s connected resources inside its card. Switch to **Canvas** for free placement, pinch zoom and port dragging. Switching views preserves your graph.

## What runs on the server

Node validates saved drafts, rejects incompatible ports and cycles, and checks that all nodes have complete paths before a run. Drafts may be incomplete. Runs evaluate the saved revision in dependency order, once per node, and stop on failure. Data travels along text connections. The two resource ports supply model and knowledge settings to the agent.

| Node | Behavior |
| --- | --- |
| Chat Input / Chat Output | Supply a message and display text or formatted JSON. |
| Text Transform | Apply a `{{input}}` template, change case, trim or count words. |
| Knowledge Base | Select a local collection and up to five articles. The agent scores exact, case-insensitive tokens in the incoming query, ignoring common English words. A title match scores three points and a body match scores one. No matching article produces an error. |
| AI Agent | Render `{{input}}` and `{{context}}` in a template. Context contains the matched titles and bodies. Connect a model resource and, when using context, a knowledge resource. |
| Language Model | **Local template** returns rendered text deterministically with no inference. **OpenAI-compatible · local** calls the configured loopback model server. |
| Database | Search a chosen table for the incoming value. Return selected columns as a JSON array. The sample order preset also supports a single record, status or tracking code. |
| API Request | Make a loopback HTTP POST to `/api/tools/statistics` or `/api/tools/time` for text counts or UTC time. No arbitrary network requests. |
| Web Search | Send input to an explicitly enabled SearXNG provider and pass result objects downstream as JSON text. |

**Dashboard**, **Run history**, article management and the integration configuration indicators use local data. “Configured” means an endpoint is set. Reachability is checked on execution. **Team** is illustrative demo data only. Roles do not grant or restrict access.

## Query a database

### Try a lookup without setup

1. Open **Integrations → Manage databases → Sample tables**. Next to `temp.customers`, choose **Query table**.
2. Choose **region** as the search column, keep **Equals**, enter `West` and check **name** and **plan**. Choose **Preview**. The two matching fictional customers are Avery Chen and Jordan Lee. The query returns only the two selected fields.
3. Choose **Edit query** to refine it, or **Use in workflow → Create workflow**. This creates a connected Chat Input → Database → Chat Output graph. Creating the workflow saves the search value locally. Run it to see the table and expand the steps to inspect the JSON. Change the input to `East` and rerun to see a different result.

### Connect a source

Go to **Integrations → Manage databases → Connect database** or use **Connect database** inside a Database node. Choose the engine, give the connection a name and supply one of the following.

| Engine | What to enter | Requirements |
| --- | --- | --- |
| SQLite | Absolute local path to an existing `.sqlite`, `.sqlite3` or `.db` file, e.g. `C:\Data\sales.sqlite` | Node opens the file read-only. No extra driver. The private workspace file and UNC paths are excluded. Use ordinary tables. Views, virtual tables, generated or hidden fields and declared BLOB columns are excluded. |
| PostgreSQL | Registered ODBC data source name (DSN) | PostgreSQL ODBC driver. Choose a DSN targeting the desired database. Non-system schemas are listed. |
| MySQL / MariaDB | Registered ODBC DSN | MySQL or MariaDB ODBC driver. Set the default database in the DSN. Only that database is listed. |
| SQL Server | Registered ODBC DSN | SQL Server ODBC driver. Set the desired database in the DSN. Tables and views visible in the current database are listed. |

**ODBC is optional.** The three server database options use a local Python 3 interpreter with `pyodbc` and a matching ODBC driver. On Windows, use an existing User or System DSN in ODBC Data Sources with the same architecture as Python. Use a dedicated account with SELECT access only to approved tables or views. The bridge requests read-only mode, which drivers may handle differently. Restrict data access in the database itself. The driver check reads installed driver names locally. It does not open a DSN. A detected driver alone does not establish connectivity.

Enter just a registered name such as `SalesReadOnly`. Use a DSN that can authenticate without an interactive prompt. The app does not accept usernames, passwords or connection strings. Node uses `ORCHESPRIG_PYTHON` if set, otherwise an existing `anaconda3` interpreter under the home directory, then `python` on PATH. For example, to choose an existing installation in PowerShell, set `$env:ORCHESPRIG_PYTHON = "C:\path\to\python.exe"` before launching Node. SQLite and the offline sample do not require Python. Nothing is installed by the app.

### Scope and data handling

- **Connect** reads the schema and registers a reference. The workspace stores the path or DSN and discovered table and column names locally. Workflows refer to a connection ID. Each query reads current records from the source. Use **Refresh schema** in Integrations to discover added columns. If a referenced table or column disappears, the lookup fails until you update the node. **Disconnect** removes the registration, preserving the original database and earlier run results.
- In an existing workflow, drag in a **Database** node or insert one using the **+** on a text connection. Select the source, table, search column, match type, return columns and row limit. The previous step supplies the trimmed, nonempty value. **Preview query** accepts a separate test value. A preview reads up to five rows, skips all downstream steps and creates no history entry.
- The server generates a single-table SELECT, checks identifiers against the catalog and binds the search value as a parameter. **Contains** and **Starts with** treat `%` and `_` literally. Case sensitivity and type conversions depend on the engine and collation. For predictable results, match a text field or supply a value compatible with the column type. No match returns `[]`. Row order is unspecified. No custom SQL, writes, joins or multi-condition filtering.
- Limits are 20 registered sources, 200 visible tables and 4,000 columns per source, 1–20 return columns and 1–100 rows per lookup. Binary results are unsupported. Large integers beyond JavaScript’s safe range are strings. ODBC decimals and dates are strings. Each external file or ODBC reader process has a 12-second limit. ODBC checks metadata and runs the query in separate connections.
- **Privacy** — A DSN may point to another machine. Connecting or refreshing contacts that database. Previewing or running a query sends the search value to it. Anyone with access to the local app can query registered sources. Successful runs and completed steps of failed runs retain row data in plaintext. Enabled downstream web search and model steps can receive that data. Use only trusted sources and nonsensitive test records.

## Optional providers

Both endpoints are unset by default. Configure only servers you trust. Stop Orchesprig and restart it from the terminal containing the desired environment variables. The URLs below are examples for services you already operate. Orchesprig does not start those services. No credentials are accepted. Use full endpoints without embedded credentials, queries or fragments. Redirects are disabled.

### Web search

Use an instance supporting the [SearXNG search API](https://docs.searxng.org/dev/search_api.html) with **JSON output enabled**. An instance may deny JSON requests with HTTP 403. Use HTTP on loopback or HTTPS for a remote instance.

```powershell
$env:ORCHESPRIG_SEARCH_URL = "http://127.0.0.1:8080/search"
node server.js
```

1. Create a **Web Search (disabled)** workflow or insert a **Web Search** step into an existing connection.
2. Open the node, verify the displayed recipient, choose the result limit, check **Enable web search**, and apply. The setting persists on that node for that endpoint. Changing the URL requires enabling the new recipient. Duplicated nodes and workflows start with search off.
3. Set **Chat Input** to your query and run. With a direct output, the run panel shows clickable results. Other downstream steps receive a JSON array of `{title, url, snippet}` objects. The snippet is the provider’s `content` field, or an empty string if omitted.

Each enabled run sends the trimmed upstream text as the `q` parameter in a GET request with `format=json`. The provider may log queries and forward them to search engines. Only enable search for text you intend to share. No natural-language phrase turns search on automatically. Uncheck the node to stop requests. Remove it from the path to run without search. Disabled, unconfigured, empty or failed searches produce explicit errors. The app does not fetch the linked pages.

### Local language model

Use an existing unauthenticated, loopback-only server that implements [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create).

```powershell
$env:ORCHESPRIG_MODEL_URL = "http://127.0.0.1:1234/v1/chat/completions"
node server.js
```

Open **Language Model**, select **OpenAI-compatible · local**, enter the exact served model ID and apply. In **AI Agent**, try a template such as `Answer using these notes. {{context}}`. Node sends the rendered template as the system message and the incoming text as the user message in a non-streaming POST. It reads `choices[0].message.content`. Missing configuration or provider errors fail the run. There is no fallback to a fabricated answer.

## Storage and limits

- The server binds to `127.0.0.1` only. This is a single-user prototype without authentication, enforced permissions, encryption at rest, multi-user collaboration or production isolation. Do not expose it to a network or use secrets in the workspace.
- `.orchesprig/workspace.sqlite` is created on first launch and ignored by Git. Messages, prompts, article text, provider results and step data may be stored in plaintext. Up to 100 completed or failed runs are retained per workflow. Deleting an article does not remove past run content. Stop Node before copying the database for a backup.
- Only the last selected workflow ID is kept in browser storage. A stale edit from another tab is rejected to prevent overwriting a newer revision. Reload to reopen the latest saved version.
- Limits include 60 nodes per workflow, 200 plain-text articles, 4,000 characters per article body or text setting, 500 characters per web query and 32,000 characters per step output. Provider requests time out after 15 seconds and responses are capped at 1 MiB. Runs stop starting new steps after 60 seconds. There are no background jobs, retries or streaming.
- Retrieval is lexical. There are no embeddings, vector indexes, crawling, autonomous tool selection or document parsers. Use a local model for generation over retrieved text.

## Verify

```sh
node --test
```

Tests use temporary or in-memory SQLite databases and ephemeral loopback HTTP servers. They exercise persistence across restarts, revision conflicts, graph validation, execution, local APIs, article retrieval, result rendering, search gating and model/search protocol errors. Database tests cover real SQLite files, schema changes, selected fields, parameter binding, preview limits and disconnects. The PostgreSQL, MySQL/MariaDB and SQL Server query tests use local adapter stubs. Live DSN connectivity, permissions and driver-specific behavior require verification in your own environment. The model and search tests also use local stubs. No external calls are made.

With Python 3 available, run `python -I -B test/odbc_test.py` for additional offline bridge tests. These exercise the Python code with an in-memory driver double, including read-only connection options, value conversion, row and size limits, missing drivers and error handling. They require no DSN or third-party packages.

The HTTP entry point is `server.js`. Persistence, execution and provider adapters live in `lib/`. The editor, views and shared graph rules live in `public/`. Run the Node server to use the app.
