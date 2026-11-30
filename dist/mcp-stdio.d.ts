type Environment = Record<string, string | undefined>;
export declare function runStdioMcp(input: AsyncIterable<Uint8Array>, write: (message: string) => void, env: Environment): Promise<void>;
export {};
//# sourceMappingURL=mcp-stdio.d.ts.map