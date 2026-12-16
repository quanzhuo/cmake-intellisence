import { Token } from "antlr4";
import { DocumentSymbol, Position, Range, SymbolKind } from "vscode-languageserver-protocol";
import { FunctionCmdContext, FunctionDefinitionContext, MacroCmdContext, MacroDefinitionContext, OptionCmdContext, SetCmdContext } from "./generated/CMakeParser";
import CMakeParserListener from "./generated/CMakeParserListener";

export class SymbolListener extends CMakeParserListener {
    private symbols: DocumentSymbol[] = [];
    private scopeStack: DocumentSymbol[] = [];
    // Keep one entry per definition even if the definition could not be converted to a symbol,
    // so a malformed definition cannot pop its parent scope.
    private definitionStack: Array<DocumentSymbol | null> = [];

    private createDocumentSymbol(token: Token, kind: SymbolKind, rangeStartToken?: Token): DocumentSymbol {
        const position = Position.create(token.line - 1, token.column);
        const endPosition = Position.create(token.line - 1, token.column + token.text.length);
        const selectionRange: Range = Range.create(position, endPosition);
        const range = rangeStartToken
            ? Range.create(Position.create(rangeStartToken.line - 1, rangeStartToken.column), endPosition)
            : selectionRange;

        return {
            name: token.text,
            kind: kind,
            range: range,
            selectionRange: selectionRange,
            children: []
        };
    }

    private pushSymbol(symbol: DocumentSymbol): void {
        if (this.scopeStack.length > 0) {
            const parent = this.scopeStack[this.scopeStack.length - 1];
            parent.children!.push(symbol);
        } else {
            this.symbols.push(symbol);
        }
        this.scopeStack.push(symbol);
    }

    private closeDefinition(endToken: Token | undefined): void {
        const symbol = this.definitionStack.pop();
        if (!symbol) {
            return;
        }
        this.scopeStack.pop();
        if (!endToken) {
            return;
        }
        const endPosition = Position.create(endToken.line - 1, endToken.column + endToken.text.length);
        symbol.range = Range.create(symbol.range.start, endPosition);
    }

    private createFunctionOrMacroSymbol(ctx: FunctionCmdContext | MacroCmdContext, kind: SymbolKind): DocumentSymbol | undefined {
        const args = ctx.argument_list();
        if (!args || args.length === 0) {
            return undefined;
        }
        const nameToken = args[0].start;
        return this.createDocumentSymbol(nameToken, kind, ctx.start);
    }

    private enterDefinition(cmd: FunctionCmdContext | MacroCmdContext | undefined, kind: SymbolKind): void {
        const symbol = cmd ? this.createFunctionOrMacroSymbol(cmd, kind) : undefined;
        if (symbol) {
            this.pushSymbol(symbol);
        }
        this.definitionStack.push(symbol ?? null);
    }

    enterFunctionDefinition = (ctx: FunctionDefinitionContext): void => {
        this.enterDefinition(ctx.functionCmd(), SymbolKind.Function);
    };

    exitFunctionDefinition = (ctx: FunctionDefinitionContext): void => {
        this.closeDefinition(ctx.endFunctionCmd()?.stop ?? ctx.stop);
    };

    enterMacroDefinition = (ctx: MacroDefinitionContext): void => {
        this.enterDefinition(ctx.macroCmd(), SymbolKind.Function);
    };

    exitMacroDefinition = (ctx: MacroDefinitionContext): void => {
        this.closeDefinition(ctx.endMacroCmd()?.stop ?? ctx.stop);
    };

    private handleVariable(ctx: SetCmdContext | OptionCmdContext): void {
        const args = ctx.argument_list();
        if (!args || args.length === 0) {
            return;
        }
        const varNameToken = args[0].start;
        const varSymbol = this.createDocumentSymbol(varNameToken, SymbolKind.Variable);
        if (this.scopeStack.length > 0) {
            const currentScope = this.scopeStack[this.scopeStack.length - 1];
            currentScope.children!.push(varSymbol);
        } else {
            this.symbols.push(varSymbol);
        }
    }

    enterSetCmd = (ctx: SetCmdContext): void => {
        this.handleVariable(ctx);
    };

    enterOptionCmd = (ctx: OptionCmdContext): void => {
        this.handleVariable(ctx);
    };

    getSymbols(): DocumentSymbol[] {
        return this.symbols;
    }
}
