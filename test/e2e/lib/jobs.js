// Waits until a job has finished or failed, for at most 60 seconds. Use it in the post-response script of the
// request that starts the job; the next request then reads the job and checks that it is FINISHED:
//   await waitForJob(require("axios"), bru, res.getBody());
// Returns the ID of the job in the response, or null if there is none.
async function waitForJob(axios, bru, body) {
  const match = String(body).match(/<(?:\w+:)?job\b[^>]*\sid="(\d+)"/);
  if (!match) return null;
  const url = `${bru.getEnvVar("baseUrl")}/services/job/${match[1]}.json`;
  const auth = { username: bru.getEnvVar("username"), password: bru.getEnvVar("password") };
  for (let i = 0; i < 120; i++) {
    const response = await axios.get(url, { auth });
    if (["FINISHED", "FAILED", "CANCELLED", "DELETED"].includes(response.data.job.status)) break;
    await bru.sleep(500);
  }
  return match[1];
}

// Waits until all workflows of an event have finished, for at most 60 seconds:
//   await waitForWorkflows(require("axios"), bru, bru.getVar("eventId"));
async function waitForWorkflows(axios, bru, eventId) {
  const url = `${bru.getEnvVar("baseUrl")}/workflow/mediaPackage/${eventId}/hasActiveWorkflows`;
  const auth = { username: bru.getEnvVar("username"), password: bru.getEnvVar("password") };
  for (let i = 0; i < 120; i++) {
    const response = await axios.get(url, { auth });
    if (String(response.data) !== "true") break;
    await bru.sleep(500);
  }
}

// Waits until an operation of a workflow pauses, for at most 60 seconds. The first operation has the number 0:
//   await waitForPause(require("axios"), bru, bru.getVar("workflowId"), 0);
async function waitForPause(axios, bru, workflowId, operation) {
  const url = `${bru.getEnvVar("baseUrl")}/workflow/instance/${workflowId}.json`;
  const auth = { username: bru.getEnvVar("username"), password: bru.getEnvVar("password") };
  for (let i = 0; i < 120; i++) {
    const response = await axios.get(url, { auth });
    const operations = [].concat(response.data.workflow.operations.operation);
    if (["PAUSED", "FAILED"].includes(operations[operation].state)) break;
    await bru.sleep(500);
  }
}

module.exports = { waitForJob, waitForWorkflows, waitForPause };
