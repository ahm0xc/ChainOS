import { projectEndpoints } from "./projects";
import { runEndpoints } from "./runs";
import { workflowEndpoints } from "./workflows";

export const endpoints = [...projectEndpoints, ...workflowEndpoints, ...runEndpoints];
