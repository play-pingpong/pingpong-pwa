/**
 * Core types shared across PingPong packages
 * HTTP-specific types have been moved to pingpong-fetch package
 */

import type { ProjectAssertion } from './format/assertions.js';

// Re-export commonly used HTTP types for convenience
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
export interface HttpHeaders {
  [key: string]: string | string[];
}

// Basic HTTP request/response types for core utilities
export interface HttpRequest {
  method: HttpMethod;
  url: string;
  headers?: HttpHeaders;
  body?: string | Uint8Array | ArrayBuffer | Blob | FormData | URLSearchParams | ReadableStream<Uint8Array>;
  timeout?: number;
  signal?: AbortSignal;
  followRedirects?: boolean;
  maxRedirects?: number;
  retries?: number;
  retryDelay?: number;
  validateStatus?: (status: number) => boolean;
  credentials?: 'omit' | 'same-origin' | 'include';
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: HttpHeaders;
  body: string;
  time: number;
  size: number;
}

export interface Environment {
  name: string;
  variables: Record<string, string>;
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  requests: SavedRequest[];
  folders?: CollectionFolder[];
  environment?: string;
  baseURL?: string;
  headers?: HttpHeaders;
  assertions?: (Assertion | ProjectAssertion)[]; // Collection-level assertions applied to all requests
  createdAt?: number;
  updatedAt?: number;
  isDefault?: boolean; // Mark as default/system collection
  isHidden?: boolean; // Hide from UI (for default collections that user wants to hide)
}

export interface CollectionFolder {
  id: string;
  name: string;
  description?: string;
  requests: SavedRequest[];
  folders?: CollectionFolder[];
}

export interface SavedRequest {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  headers?: HttpHeaders;
  body?: string;
  description?: string;
  folder?: string;
  extracts?: Extract[]; // Array of Extract objects
  assertions?: (Assertion | ProjectAssertion)[]; // Array of Assertion objects
  createdAt?: number;
  updatedAt?: number;
}

export interface Cookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  expires?: Date;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface CookieJar {
  [domain: string]: Cookie[];
}

export interface Assertion {
  id?: string;
  type: 'status' | 'header' | 'body' | 'time' | 'size' | 'custom';
  condition: string; // e.g., "equals", "contains", "matches", "greaterThan", "lessThan", "exists", "notExists"
  field?: string; // For header assertions: header name to check
  jsonPath?: string; // For body assertions: JSONPath expression
  expected?: any;
  actual?: any;
  passed?: boolean;
  message?: string;
}

export interface AssertionResult {
  assertionId?: string;
  type: string;
  condition: string;
  expected?: any;
  actual?: any;
  passed: boolean;
  message: string;
}

export interface Extract {
  name: string;
  path: string; // JSONPath or regex
  type: 'json' | 'header' | 'regex';
}

export interface RequestRunResult {
  requestId: string;
  requestName: string;
  method: HttpMethod;
  url: string;
  status: number;
  statusText: string;
  headers: HttpHeaders;
  body: string;
  time: number;
  size: number;
  passed: boolean;
  assertions: AssertionResult[];
  extractedVariables?: Record<string, any>;
  error?: string;
}

export interface PostmanCollection {
  info: {
    name: string;
    description?: string;
    version?: string;
  };
  item: PostmanItem[];
  auth?: any;
  variable?: Array<{ key: string; value: string }>;
}

export interface PostmanItem {
  name: string;
  description?: string;
  item?: PostmanItem[];
  request?: {
    method: HttpMethod;
    header?: Array<{ key: string; value: string }>;
    body?: {
      mode?: string;
      raw?: string;
    };
    url?: {
      raw?: string;
      protocol?: string;
      host?: string[];
      path?: string[];
      query?: Array<{ key: string; value: string }>;
    };
  };
}
