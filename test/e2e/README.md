# Opencast API Tests

End-to-end tests for the Opencast REST APIs, written as a [Bruno](https://www.usebruno.com/) collection.
They run in CI against a freshly built Opencast (see the step "run bruno tests" in
`.github/workflows/test-opencast-build.yml`) and can be run locally against any Opencast instance.

## Layout

| Path                                | Content                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `bruno.json`                        | Collection name and the folders Bruno ignores (`node_modules`, `.git`)     |
| `collection.bru`                    | Basic auth for all requests with `{{username}}` and `{{password}}`         |
| `environments/local.bru`            | All addresses set to `http://localhost:8080`, user `admin`                 |
| `environments/develop.bru`          | Same as `local.bru` for `https://develop.opencast.org`                     |
| `tests/**/*.bru`                    | One file per request                                                       |
| `tests/**/folder.bru`               | Folder name and its position in the run (`seq`)                            |
| `lib/structure.js`                  | Helper for checking the complete structure of a response                   |
| `lib/jobs.js`                       | Helper for waiting until a job is finished                                 |
| `scripts/report.js`                 | Writes the job summary, error annotations and pull request comment in CI   |
| `test.mp4`                          | Video uploaded by `ingest` (track, attachment) and `api_events` (track)    |
|                                     | and by `playlist`, `timelinepreviews`, `videogrid` and `waveform` (track)  |
| `catalog.xml`                       | Dublin Core episode catalog uploaded by `ingest`                           |
| `mediapackage.zip`                  | Zipped media package for `addZippedMediaPackage` (only a `manifest.xml`)   |
| `package.json`, `package-lock.json` | Bruno CLI version for `npm ci`, pinned with all its dependencies           |

Environment variables:

| Variable              | Meaning                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------- |
| `baseUrl`             | Admin node, used by all requests that don't need another node                           |
| `searchBaseUrl`       | Node running the search service, used by `search` (presentation node in a cluster)      |
| `presentationBaseUrl` | Presentation node, used by `distribution`, `oaipmhinfo`, `play` and `tobira`            |
| `workerBaseUrl`       | Worker node, used by `composer`, `youtube` and to start the jobs in `timelinepreviews`, |
|                       | `videogrid` and `waveform`                                                              |
| `username`            | User for basic auth, `admin` in both environments                                       |
| `password`            | Secret, never stored in the repository. Pass it with `--env-var` or enter it in the app |

## Running the Tests

### Command Line

```sh
cd test/e2e
npm ci
npx bru run tests -r --env local --env-var password=opencast
```

Run a single folder or a single request:

```sh
npx bru run tests/ingest -r --env local --env-var password=opencast
npx bru run tests/api/api_base/get_api.bru --env local --env-var password=opencast
```

Any environment variable can be overridden with `--env-var`, for example the addresses of the other nodes for a
distributed setup:

```sh
npx bru run tests -r --env local --env-var password=opencast \
  --env-var searchBaseUrl=http://localhost:8081 \
  --env-var presentationBaseUrl=http://localhost:8081 \
  --env-var workerBaseUrl=http://localhost:8082
```

Add `--reporter-html results.html` or `--reporter-junit results.xml` for a report.

The `develop` environment works the same way, but the tests create and delete data on develop.opencast.org.

### Results in CI

After the run, `scripts/report.js` turns the JSON report into:

- a comment on the pull request, which is updated after every run
- a summary on the page of the workflow run, with the same content
- error annotations for the failed requests (GitHub shows at most 10, the summary lists all of them)

The comment comes from a second workflow, `.github/workflows/pr-comment-test-results.yml`. GitHub always runs it in the
version of the default branch, so changes to the comment only take effect after they are merged.

### Bruno App

1. Install the Bruno desktop app from [usebruno.com](https://www.usebruno.com/).
2. Select **Open Collection** at the top left and choose the folder `test/e2e`.
3. Select `local` or `develop` as the environment at the top right.
4. Open the environment settings, go to secrets and enter the value of `password`.
5. Right-click the folder `tests` (or any folder below it), click **Run** and then **Recursive Run**, so the subfolders
   run as well.

## Writing Tests

### Independent Folders

Every folder is self-contained: it creates the data it needs, sets its own variables and deletes what it
created. No folder depends on another one, so each folder can be run on its own and the folders can run in any
order. 

### Order Within a Folder

Requests run in the order of their `seq` value, and later requests use variables set by earlier ones.
Folders that create a resource create it first, then read and modify it, send invalid requests and finally
delete it. `ingest` and `agents` are longer step-by-step flows.

Each folder describes its structure and where new requests go in the `docs` block of its `folder.bru`, which
the Bruno app shows in the folder's **Docs** tab.

### Checking Responses

Every test checks:

- the exact status code
- the content type
- the complete structure of the response, with `checkJson` or `checkXml` from `lib/structure.js`

```js
tests {
  const { checkJson, listOf } = require("./lib/structure.js");

  test("Response should have the complete structure", function() {
    checkJson(res.getBody(), {
      total: "integer",
      results: [{ id: "string", "description?": "string", tags: listOf("string") }]
    });
  });
}
```

A missing or additional field and a changed type fail the test. `?` marks an optional field, a list in `[ ]` must
not be empty, and `listOf` also accepts an empty one. The comments in `lib/structure.js` describe the other helpers.

### Waiting for Jobs

A request that starts a job waits for it in its post-response script with `waitForJob` from `lib/jobs.js`, and the
next request reads the job and checks that it is `FINISHED` (see `waveform/create_waveform.bru` and
`waveform/get_waveform_job.bru`). A track needs its duration and streams before a job can use it, so the media
folders inspect it first.

A request that starts or resumes a workflow with a pause waits with `waitForPause` (see `workflow/post_start.bru`).

### Rules

- Every folder deletes what it creates, so repeated runs do not leave data behind.
- Names of created resources must not collide with leftovers from earlier runs, for example by adding a
  random suffix in a pre-request script (see `api_groups/post_group.bru`).
- In a cluster, a request must go to a node that runs its service (see the environment variables). The other nodes
  answer 404 or 405, so a test that expects 404 would pass there by accident. The features `opencast-admin`,
  `opencast-presentation` and `opencast-worker` in `assemblies/karaf-features/src/main/feature/feature.xml` list the
  modules of each node.
- An invalid test is named after its valid counterpart with the suffix `_invalid`
  (`post_series.bru` and `post_series_invalid.bru`). When the valid request changes, update the invalid one too.
