import axios, { AxiosError, AxiosInstance } from "axios";
import {
  ApiBadRequestError,
  ApiHttpError,
  ApiServerError,
  Joystick,
  MultipleContentsApiError,
} from "@getjoystick/joystick-js";
import { errorMessage } from "../../../errors.mjs";

// The SDK's ApiClient interface (not exported by name).
type ApiClient = NonNullable<NonNullable<ConstructorParameters<typeof Joystick>[1]>["apiClient"]>;
type GetDynamicContent = ApiClient["getDynamicContent"];

export type ResilientClientOptions = {
  baseUrl: string;
  // Per attempt.
  timeoutMs: number;
  // Extra attempts after the first one, for network errors, timeouts and 5xx responses.
  retries: number;
  // Wait before retry n is n × retryDelayMs.
  retryDelayMs: number;
};

const DEFAULTS: ResilientClientOptions = {
  baseUrl: "https://api.getjoystick.com",
  timeoutMs: 30000,
  retries: 2,
  retryDelayMs: 1000,
};

// A Joystick API client for the SDK, as its built-in client (same request, same errors), but every request has a
// timeout, and network errors, timeouts and server errors are retried. The built-in client has neither, so a slow
// or dropped connection to Joystick made the run wait forever with no message.
export class ResilientJoystickApiClient implements ApiClient {
  private readonly http: AxiosInstance;
  private readonly options: ResilientClientOptions;

  constructor(apiKey: string, options: Partial<ResilientClientOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.http = axios.create({
      baseURL: this.options.baseUrl,
      timeout: this.options.timeoutMs,
      headers: { Accept: "application/json", "Content-Type": "application/json", "x-api-key": apiKey },
      responseType: "json",
      validateStatus: (status) => status === 200,
    });
  }

  getDynamicContent: GetDynamicContent = async (contentIds, payload, responseType) => {
    const { params, semVer, userId = "" } = payload;
    const data = await this.withRetries(contentIds.join(", "), async () => {
      const response = await this.http.post(
        "/api/v1/combine/",
        { u: userId, v: semVer, p: params },
        { params: { c: JSON.stringify(contentIds), dynamic: "true", responseType } },
      );
      return response.data as Record<string, unknown>;
    });
    // As the SDK: a content that could not be returned comes back as an error string.
    const contentErrors = Object.values(data)
      .filter((value) => typeof value === "string")
      .map((value) => `- ${value}`);
    if (contentErrors.length > 0) {
      throw new MultipleContentsApiError(contentErrors.join("\n"));
    }
    return data as Awaited<ReturnType<GetDynamicContent>>;
  };

  // Witcher only reads configs.
  async publishContentUpdate(): Promise<void> {
    throw new Error("Witcher does not publish content to Joystick.");
  }

  private async withRetries<T>(contents: string, request: () => Promise<T>): Promise<T> {
    const attempts = this.options.retries + 1;
    for (let attempt = 1; ; attempt++) {
      try {
        return await request();
      } catch (e) {
        const reason = describeFailure(e, this.options.timeoutMs);
        if (!isRetryable(e)) {
          throw toSdkError(e);
        }
        if (attempt >= attempts) {
          throw new Error(`Could not get ${contents} from Joystick after ${attempts} attempts: ${reason}`, {
            cause: e,
          });
        }
        console.error(
          `⚠️  Joystick request for ${contents} failed (${reason}); retrying (attempt ${attempt + 1} of ${attempts})...`,
        );
        await new Promise((resolve) => setTimeout(resolve, attempt * this.options.retryDelayMs));
      }
    }
  }
}

// Network errors, timeouts and 5xx responses can pass on a new attempt; 4xx responses (for example a wrong API
// key) cannot.
function isRetryable(e: unknown): boolean {
  if (!(e instanceof AxiosError)) {
    return false;
  }
  return e.response === undefined || e.response.status >= 500;
}

function describeFailure(e: unknown, timeoutMs: number): string {
  if (e instanceof AxiosError && (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT")) {
    return `timed out after ${timeoutMs} ms`;
  }
  if (e instanceof AxiosError && e.response) {
    return `HTTP ${e.response.status}`;
  }
  return errorMessage(e);
}

// The SDK's errors for HTTP failures, so its callers see what they saw before.
function toSdkError(e: unknown): unknown {
  if (e instanceof AxiosError && e.response) {
    const { status } = e.response;
    if (status >= 400 && status < 500) return new ApiBadRequestError(e.message);
    if (status >= 500) return new ApiServerError(e.message);
    return new ApiHttpError(e.message);
  }
  return e;
}
