export const notificationQueueName = "integris-notifications";
export const sendJobName = "send";

/** Waits 5, 10, 20, 40 seconds between the five tries. */
export const sendJobOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: 500,
  removeOnFail: 500,
};

export const channelSecretPurpose = "notification-channel";
