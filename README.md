# Policy Agent

Upload your policy documents (PDF, TXT or Markdown) and ask questions about them.
The agent finds the passages that answer your question **by meaning**, not only by matching words.
Before you ask, you choose how it measures "close": **cosine similarity** or **L2 distance**.

Built with SAP CAP (Node.js), SAPUI5 and CAP's vector embeddings. Everything runs on your computer.

## What you need

- Node.js 22.12 or newer
- About 90 MB of disk space for the AI model. It downloads by itself the first time you start the app, into `.cds/models` in your home folder.

## Start it

```
npm install
npm run setup
npm start
```

Then open http://localhost:4004/policy/webapp/index.html

| Command | What it does |
|---|---|
| `npm install` | Downloads the libraries |
| `npm run setup` | Creates the database file `db.sqlite`. **Careful:** it also deletes all uploaded documents. Run it once, and again only after you change `db/schema.cds` |
| `npm start` | Starts the server on port 4004. It restarts by itself when you save a file |

## Use it

1. Click **Upload policy** (top right) and choose a PDF, TXT or MD file.
2. On the **Ask** tab, type a question in the bar at the bottom.
3. Pick **Cosine similarity** or **L2 distance**, then click **Ask**.
4. You get up to 3 passages, each with its file, page and score, and two charts.
5. **Documents** tab: click a document to see its passages. Click a passage to see the 3 most similar passages.
6. **Clusters** tab: every passage is a dot. Passages with similar meaning sit close together.

## Run the tests

```
npm test
```

13 tests. They use an empty database in memory, so your `db.sqlite` is never touched.

To try the API by hand, open [test/policy-agent.http](test/policy-agent.http) with the VS Code extension "REST Client" while `npm start` runs. Those requests do use your real database.

## How it works, in 30 seconds

- **Upload:** file → text → remove headers and footers → cut into small chunks (passages) → save.
  While saving, the database turns each passage into an **embedding**: 384 numbers that describe its meaning.
- **Ask:** your question gets an embedding too. The database compares it with every passage.
  The 3 closest that pass a cutoff are the answer.
- **Cosine similarity** measures the angle between two embeddings: higher = closer.
  **L2 distance** measures the straight line between them: lower = closer.
  With this model both always put the passages in the same order.

The whole story, from the basics: [Policy Agent explained, from the basics](https://claude.ai/artifact/7r5AXmuaXDqUK2YT8mQkRX)

## Settings you might want to change

| What | Where | Now |
|---|---|---|
| Chunk size, in characters | [srv/policy-service.js line 118](srv/policy-service.js#L118) | 50 |
| Cutoff (how close a passage must be) | [srv/settings.js line 8](srv/settings.js#L8) | 0.3 |
| Passages per answer | [srv/policy-service.js lines 59 and 64](srv/policy-service.js#L59) | 3 |
| Similar passages shown | [app/policy/webapp/Main.view.xml line 59](app/policy/webapp/Main.view.xml#L59) | 3 |
| Bars in the chart | [app/policy/webapp/charts.js line 31](app/policy/webapp/charts.js#L31) | 8 |
| File types you can upload | [app/policy/webapp/Main.view.xml line 8](app/policy/webapp/Main.view.xml#L8) | pdf, txt, md |

After you change the chunk size, upload your documents again. Passages that already exist keep their old size.

## If something goes wrong

- **"No text found"**: the PDF is a scan (pictures of text). Use a PDF with real text in it.
- **The first start is slow**: the AI model is downloading. This happens only once.
- **Errors after you changed `db/schema.cds`**: run `npm run setup` (it deletes your documents), then `npm start`.

## Files

```
db/schema.cds               the data: documents, passages, embeddings
srv/policy-service.cds      the API the screen uses
srv/policy-service.js       the agent: reads files, makes passages, searches
srv/analytics-service.cds   the API for the charts
srv/analytics-service.js    chart data: scores and the 2D map
srv/settings.js             the cutoff and the model name
app/policy/webapp/          the screen (SAPUI5)
test/                       automatic tests and example requests
package.json                commands, libraries, database settings
```

## What each line does

Click a line number to jump to it.

### [package.json](package.json): commands and settings

| Line | What it does |
|---|---|
| [6](package.json#L6) | `npm run setup` runs `cds deploy`: creates the tables in `db.sqlite` |
| [7](package.json#L7) | `npm start` runs `cds watch`: starts the server, restarts on save |
| [8](package.json#L8) | `npm test` runs `chest`: runs the tests |
| [11](package.json#L11) | `@sap/cds`: SAP CAP itself |
| [12](package.json#L12) | `unpdf`: reads the text out of PDFs |
| [15](package.json#L15) | `@cap-js/ai`: the local AI model that makes the embeddings |
| [16](package.json#L16) | `@cap-js/cds-test`: helpers for the tests |
| [17](package.json#L17) | `@cap-js/sqlite`: the database. It also brings `cosine_similarity` and `l2distance` |
| [18–21](package.json#L18-L21) | Helpers `@cap-js/ai` needs to download and run the model, and the `cds` command line tools |
| [23–32](package.json#L23-L32) | Use SQLite, stored in the file `db.sqlite` |

### [db/schema.cds](db/schema.cds): the data

| Line | What it does |
|---|---|
| [1](db/schema.cds#L1) | Borrows `cuid` (automatic ID) and `managed` (created and changed, at and by) from CAP |
| [3](db/schema.cds#L3) | All names start with `policy.` |
| [8](db/schema.cds#L8) | `Documents`: one row per uploaded file |
| [9](db/schema.cds#L9) | The file name |
| [10–11](db/schema.cds#L10-L11) | The file itself and its type. CAP handles the upload and download |
| [12](db/schema.cds#L12) | The document's passages. Deleting the document deletes them too |
| [18](db/schema.cds#L18) | `Chunks`: one row per passage |
| [19–21](db/schema.cds#L19-L21) | Which document, which page, and the text (at most 2,000 characters) |
| [27](db/schema.cds#L27) | Adds the AI parts to `Chunks` |
| [30](db/schema.cds#L30) | **`embedding`**: the database computes the 384 numbers whenever `text` is saved |
| [32](db/schema.cds#L32) | `similar`: a link from a passage to its similar passages |
| [36](db/schema.cds#L36) | `SimilarChunks`: every passage paired with every other passage |
| [44](db/schema.cds#L44) | `score`: cosine similarity (higher = more similar) |
| [45](db/schema.cds#L45) | `distance`: L2 distance (lower = more similar) |

### [srv/policy-service.cds](srv/policy-service.cds): the API

| Line | What it does |
|---|---|
| [3](srv/policy-service.cds#L3) | The service. It is served at `/odata/v4/policy` |
| [4](srv/policy-service.cds#L4) | Documents: list, add, delete, upload the file |
| [5](srv/policy-service.cds#L5) | Passages, without the 384 numbers |
| [6](srv/policy-service.cds#L6) | Similar passages |
| [9](srv/policy-service.cds#L9) | `processDocument`: turns an uploaded file into passages |
| [11](srv/policy-service.cds#L11) | The two methods: `cosine` or `l2` |
| [14–20](srv/policy-service.cds#L14-L20) | `searchChunks`: the agent. In: a question and a method. Out: the best passages |

### [srv/policy-service.js](srv/policy-service.js): the agent

**Setup**

| Line | What it does |
|---|---|
| [8–9](srv/policy-service.js#L8-L9) | The service's tables, and the database's tables (only those include `embedding`) |
| [12–17](srv/policy-service.js#L12-L17) | When a passage is read together with its similar passages, keep the best 3 |
| [21–23](srv/policy-service.js#L21-L23) | Similar passages: best first |

**Upload: `processDocument`**

| Line | What it does |
|---|---|
| [28–29](srv/policy-service.js#L28-L29) | Load the file. Not there → error |
| [31](srv/policy-service.js#L31) | Read the file's bytes |
| [32–33](srv/policy-service.js#L32-L33) | A PDF gives one text per page. Any other file is one page of text |
| [37](srv/policy-service.js#L37) | Remove headers and footers |
| [38–39](srv/policy-service.js#L38-L39) | Cut each page into chunks, and remember the page number |
| [40](srv/policy-service.js#L40) | Keep the header and footer text once, as "Document info: …" |
| [41](srv/policy-service.js#L41) | No text at all → error (a scanned PDF) |
| [44](srv/policy-service.js#L44) | Delete older copies of the same file |
| [45–46](srv/policy-service.js#L45-L46) | Save the passages. The database adds the embeddings |

**Ask: `searchChunks`**

| Line | What it does |
|---|---|
| [53](srv/policy-service.js#L53) | Empty question → error |
| [55–60](srv/policy-service.js#L55-L60) | L2: smallest distance first, keep the best 3, drop those above the cutoff |
| [61–65](srv/policy-service.js#L61-L65) | Cosine: highest similarity first, keep the best 3, drop those below the cutoff |
| [66](srv/policy-service.js#L66) | Found something → that is the answer |
| [70–77](srv/policy-service.js#L70-L77) | Nothing close enough → look for passages that contain a word of the question (5 or more letters) |

**Helpers**

| Line | What it does |
|---|---|
| [85–89](srv/policy-service.js#L85-L89) | `readPdf`: the text of each PDF page |
| [93](srv/policy-service.js#L93) | `removeRepeatedLines` starts |
| [94](srv/policy-service.js#L94) | Fewer than 3 pages → remove nothing |
| [96](srv/policy-service.js#L96) | Compare lines by their letters only, so "Page 1 of 3" and "Page 2 of 3" count as the same line |
| [97–102](srv/policy-service.js#L97-L102) | A line found on at least half of the pages is a header or footer |
| [110–112](srv/policy-service.js#L110-L112) | Keep those lines once, without page numbers |
| [113](srv/policy-service.js#L113) | Remove them from every page |
| [118](srv/policy-service.js#L118) | **`splitIntoChunks`, and the chunk size** |
| [119–122](srv/policy-service.js#L119-L122) | Split the text at blank lines and sentence ends |
| [124–133](srv/policy-service.js#L124-L133) | Add sentences to a chunk until the next one would go over the size |
| [136](srv/policy-service.js#L136) | Cut anything longer than 2,000 characters |

### [srv/settings.js](srv/settings.js): shared settings

| Line | What it does |
|---|---|
| [4](srv/settings.js#L4) | The model name for SAP HANA Cloud (ignored on your computer) |
| [8](srv/settings.js#L8) | **The cutoff**: a passage needs a cosine similarity of at least 0.3 |
| [9](srv/settings.js#L9) | The same cutoff for L2 distance (about 1.18) |

### [srv/analytics-service.cds](srv/analytics-service.cds): the API for the charts

| Line | What it does |
|---|---|
| [2–8](srv/analytics-service.cds#L2-L8) | A dot on the chart: a passage with x and y |
| [11](srv/analytics-service.cds#L11) | `getEmbeddingProjection`: every passage as a dot (Clusters tab) |
| [13–17](srv/analytics-service.cds#L13-L17) | A passage with its scores for one question |
| [19–25](srv/analytics-service.cds#L19-L25) | The chart data for one question: where the question lands, the cutoffs, all passages |
| [28](srv/analytics-service.cds#L28) | `compareQuestion`: gets that chart data |

### [srv/analytics-service.js](srv/analytics-service.js): the chart data

| Line | What it does |
|---|---|
| [5–52](srv/analytics-service.js#L5-L52) | `pca2d`: squeezes 384 numbers into 2 (x and y), so passages can be drawn. Code from the CAP video |
| [10–12](srv/analytics-service.js#L10-L12) | Move the middle of all passages to 0 |
| [15–26](srv/analytics-service.js#L15-L26) | Find the direction in which the passages differ most |
| [29–31](srv/analytics-service.js#L29-L31) | That is the first direction (x) |
| [34–41](srv/analytics-service.js#L34-L41) | Take it out, and find the next one (y) |
| [43–44](srv/analytics-service.js#L43-L44) | x and y for every passage |
| [47–50](srv/analytics-service.js#L47-L50) | `project`: puts a new vector (your question) on the same chart |
| [55](srv/analytics-service.js#L55) | The database gives vectors as text. Turn them into numbers |
| [59–75](srv/analytics-service.js#L59-L75) | `getEmbeddingProjection`: all passages become dots |
| [79–110](srv/analytics-service.js#L79-L110) | `compareQuestion` |
| [83–89](srv/analytics-service.js#L83-L89) | One query: cosine and L2 for every passage, plus the question's embedding |
| [92–93](srv/analytics-service.js#L92-L93) | Make the chart, and place the question on it |

### [app/policy/webapp/index.html](app/policy/webapp/index.html): the page

| Line | What it does |
|---|---|
| [7](app/policy/webapp/index.html#L7) | Lets the app fill the whole window |
| [8–15](app/policy/webapp/index.html#L8-L15) | Loads SAPUI5 from SAP's servers, with the Horizon theme |
| [14](app/policy/webapp/index.html#L14) | Files named `policy/…` come from this folder |
| [18–19](app/policy/webapp/index.html#L18-L19) | Starts the app |

### [app/policy/webapp/manifest.json](app/policy/webapp/manifest.json): app settings

| Line | What it does |
|---|---|
| [8–14](app/policy/webapp/manifest.json#L8-L14) | Where the data comes from: `/odata/v4/policy/` |
| [17](app/policy/webapp/manifest.json#L17) | The first screen: `Main.view.xml` |
| [22–27](app/policy/webapp/manifest.json#L22-L27) | The data model. `autoExpandSelect` loads only the columns the screen shows |

### [app/policy/webapp/Component.js](app/policy/webapp/Component.js): the app

| Line | What it does |
|---|---|
| [4–9](app/policy/webapp/Component.js#L4-L9) | The app itself. It reads its settings from `manifest.json` |

### [app/policy/webapp/Main.view.xml](app/policy/webapp/Main.view.xml): what you see

| Line | What it does |
|---|---|
| [4](app/policy/webapp/Main.view.xml#L4) | The page. The question bar shows only on the Ask tab |
| [7–8](app/policy/webapp/Main.view.xml#L7-L8) | The **Upload policy** button (pdf, txt, md) |
| [11](app/policy/webapp/Main.view.xml#L11) | The three tabs |
| [15–26](app/policy/webapp/Main.view.xml#L15-L26) | **Ask** tab: the chat |
| [22](app/policy/webapp/Main.view.xml#L22) | The charts under an answer |
| [30–43](app/policy/webapp/Main.view.xml#L30-L43) | **Documents** tab: the documents, newest first, each with a delete button |
| [45–56](app/policy/webapp/Main.view.xml#L45-L56) | The passages of the chosen document, by page |
| [58–72](app/policy/webapp/Main.view.xml#L58-L72) | The 3 most similar passages of the chosen passage, with both scores |
| [59](app/policy/webapp/Main.view.xml#L59) | `length: 3`: asks the server for 3 rows only |
| [76–81](app/policy/webapp/Main.view.xml#L76-L81) | **Clusters** tab: the map |
| [88](app/policy/webapp/Main.view.xml#L88) | The question box |
| [93–96](app/policy/webapp/Main.view.xml#L93-L96) | **The similarity method picker** |
| [98](app/policy/webapp/Main.view.xml#L98) | The **Ask** button |

### [app/policy/webapp/Main.controller.js](app/policy/webapp/Main.controller.js): what happens when you click

| Line | What it does |
|---|---|
| [10–11](app/policy/webapp/Main.controller.js#L10-L11) | The addresses of the two services |
| [14–21](app/policy/webapp/Main.controller.js#L14-L21) | `call`: talks to the server and turns errors into readable messages |
| [30](app/policy/webapp/Main.controller.js#L30) | `literal`: puts your question safely into a URL |
| [35](app/policy/webapp/Main.controller.js#L35) | Screen state: open tab, question, method, chat messages |
| [44–66](app/policy/webapp/Main.controller.js#L44-L66) | **Upload**, in 3 steps: |
| [54](app/policy/webapp/Main.controller.js#L54) | 1. Create the document entry |
| [55](app/policy/webapp/Main.controller.js#L55) | 2. Send the file |
| [56](app/policy/webapp/Main.controller.js#L56) | 3. Split it into passages |
| [59](app/policy/webapp/Main.controller.js#L59) | Something failed → delete the half-made entry |
| [70–98](app/policy/webapp/Main.controller.js#L70-L98) | **Ask**: |
| [76–77](app/policy/webapp/Main.controller.js#L76-L77) | Show your question and empty the box |
| [83–86](app/policy/webapp/Main.controller.js#L83-L86) | Ask for the answer and the chart data at the same time |
| [87–91](app/policy/webapp/Main.controller.js#L87-L91) | Write each passage with its file, page and score ("word match" if the word search found it) |
| [92](app/policy/webapp/Main.controller.js#L92) | Draw the charts |
| [93–94](app/policy/webapp/Main.controller.js#L93-L94) | Show the answer, or "I could not find anything…" |
| [100–110](app/policy/webapp/Main.controller.js#L100-L110) | Add a chat message and scroll to it |
| [114–121](app/policy/webapp/Main.controller.js#L114-L121) | Click a document → its passages. Click a passage → its similar passages |
| [123–131](app/policy/webapp/Main.controller.js#L123-L131) | Delete a document |
| [141–155](app/policy/webapp/Main.controller.js#L141-L155) | Open the Clusters tab → load the dots and draw the map |

### [app/policy/webapp/charts.js](app/policy/webapp/charts.js): the pictures

| Line | What it does |
|---|---|
| [8](app/policy/webapp/charts.js#L8) | `escape`: makes text safe to put into HTML |
| [13–16](app/policy/webapp/charts.js#L13-L16) | `scale`: turns numbers into 0 to 1 |
| [22–61](app/policy/webapp/charts.js#L22-L61) | **Bar chart**: the 8 closest passages |
| [25](app/policy/webapp/charts.js#L25) | Where the cutoff line goes |
| [29–31](app/policy/webapp/charts.js#L29-L31) | Best first, keep 8 |
| [43](app/policy/webapp/charts.js#L43) | Bold = used in the answer |
| [44](app/policy/webapp/charts.js#L44) | Blue = passes the cutoff, gray = does not |
| [56–57](app/policy/webapp/charts.js#L56-L57) | The red dashed cutoff line |
| [67–101](app/policy/webapp/charts.js#L67-L101) | **Map**: passages as dots, your question as a ★ |
| [72–73](app/policy/webapp/charts.js#L72-L73) | Scale the question together with the passages, so it always fits |
| [78–80](app/policy/webapp/charts.js#L78-L80) | Lines from the ★ to the passages in the answer |
| [104–110](app/policy/webapp/charts.js#L104-L110) | Both charts side by side |
| [113–138](app/policy/webapp/charts.js#L113-L138) | **Clusters map**: every passage, one color per document |

### [test/policy-agent.test.js](test/policy-agent.test.js): the tests

| Line | What it does |
|---|---|
| [5](test/policy-agent.test.js#L5) | Use an empty database in memory. Your `db.sqlite` is never touched |
| [10](test/policy-agent.test.js#L10) | Start the CAP server for the tests |
| [13–15](test/policy-agent.test.js#L13-L15) | Safety check: stop if it is not the in-memory database |
| [26–31](test/policy-agent.test.js#L26-L31) | `upload`: the same 3 steps the screen uses |
| [33–37](test/policy-agent.test.js#L33-L37) | A small example leave policy |
| [41–159](test/policy-agent.test.js#L41-L159) | The 13 tests, one per `it(…)` |

### [test/policy-agent.http](test/policy-agent.http): example requests

| Line | What it does |
|---|---|
| [11](test/policy-agent.http#L11) | List the documents |
| [14–33](test/policy-agent.http#L14-L33) | Upload an example policy, in 3 steps |
| [36–43](test/policy-agent.http#L36-L43) | Ask: with cosine, with L2, and an unrelated question |
| [47](test/policy-agent.http#L47) | The chart data for a question |
| [50–55](test/policy-agent.http#L50-L55) | Similar passages |
| [59](test/policy-agent.http#L59) | All passages as dots |
| [63](test/policy-agent.http#L63) | Delete the example policy again |

## Learn more

- [Policy Agent explained, from the basics](https://claude.ai/artifact/7r5AXmuaXDqUK2YT8mQkRX): chunks, embeddings, similarity, charts, CAP and UI5, step by step
- [SAP CAP documentation](https://cap.cloud.sap/docs/)
- [capire/incidents-app](https://github.com/capire/incidents-app): SAP's sample this app follows (see its `embeddings` branches)
