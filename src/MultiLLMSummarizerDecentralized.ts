import fs from "fs/promises";
import { Ollama } from "ollama";

interface Summary {
  model: string;
  summary: string;
}

class MultiLLMSummarizerDecentralized {
  private ollama: Ollama;
  private models: string[];
  private maxRounds: number;

  constructor(models: string[], maxRounds = 3) {
    this.ollama = new Ollama();
    this.models = models;
    this.maxRounds = maxRounds;
  }

  async generateSummaries(text: string): Promise<Summary[]> {
    console.log("Gerando resumos...");
    return await Promise.all(
      this.models.map(async (model) => {
        const prompt = `Faça um resumo conciso do texto a seguir em torno de 200 palavras. Forneça apenas o resumo do texto e nada mais. Texto original: ${text}`;
        try {
          const response = await this.ollama.generate({ model, prompt });

          const filePath = `./src/results/decentralized/generated-summary-${model}.txt`;
          await fs.writeFile(filePath, response.response, "utf-8");

          const review = await this.judgeSummary(text, {
            model,
            summary: response.response,
          });

          const reviewFilePath = `./src/results/decentralized/review-${model}.txt`;

          await fs.writeFile(reviewFilePath, review, "utf-8");

          const afterReview = await this.ollama.generate({
            model,
            prompt: `Dado o texto original abaixo: \n${text}\n\nO resumo gerado por ${model} foi: \n${response.response}\n\nUm conjunto de críticas construtivas sobre o resumo são: \n${review}\n\nFaça um novo resumo do texto original, levando em consideração as críticas construtivas dadas. Forneça apenas o resumo do texto e nada mais.`,
          });

          const afterReviewFilePath = `./src/results/decentralized/after-review-${model}.txt`;
          await fs.writeFile(afterReviewFilePath, afterReview.response, "utf-8");

          return { model, summary: response.response };
        } catch (error) {
          console.error(`Erro ao gerar resumo com ${model}:`, error);
          return { model, summary: `Erro ao gerar resumo com ${model}` };
        }
      }),
    );
  }

  async evaluateSummaries(
    originalText: string,
    summaries: Summary[],
  ): Promise<string> {
    const votes: Record<string, number> = {};

    await Promise.all(
      this.models.map(async (model) => {
        const prompt = `Dado o texto original e os resumos gerados por ${
          this.models.length
        } LLMs, escolha o melhor resumo sem justificar a escolha. Apenas forneça o nome do modelo do melhor resumo.
        ORIGINAL:
        ${originalText}
        ${summaries
          .map((s) => `Resumo de ${s.model}: ${s.summary}`)
          .join("\n")}`;

        try {
          const { response } = await this.ollama.generate({ model, prompt });
          votes[response] = (votes[response] || 0) + 1;
        } catch (error) {
          console.error(`Erro ao avaliar resumos com ${model}:`, error);
        }
      }),
    );

    const bestSummary = Object.keys(votes).reduce(
      (a, b) => (votes[a] > votes[b] ? a : b),
      "",
    );
    const consensusReached = votes[bestSummary] > this.models.length / 2;

    return consensusReached ? bestSummary : "Nenhum consenso alcançado";
  }

  async summarizeWithConsensus(text: string): Promise<string> {
    let summaries = await this.generateSummaries(text);

    for (let round = 0; round < this.maxRounds; round++) {
      const bestModel = await this.evaluateSummaries(text, summaries);
      if (bestModel !== "Nenhum consenso alcançado") {
        console.log(
          `Round ${round + 1}: Consenso alcançado com o modelo ${bestModel}`,
        );

        const filePath = `./src/results/decentralized/evaluation.txt`;
        await fs.writeFile(filePath, bestModel, "utf-8");

        return (
          summaries.find((s) => s.model === bestModel)?.summary ||
          "Erro ao encontrar o melhor resumo"
        );
      }
      console.log(
        `Round ${round + 1}: Nenhum consenso, gerando novos resumos...`,
      );
      summaries = await this.generateSummaries(text);
    }

    console.log("Número máximo de rodadas atingido, sem consenso.");
    console.log("Realizando desempate com um modelo independente...");

    const prompt =
      "Dado o texto inicial abaixo, junto com os resumos deste texto gerados por " +
      this.models.length +
      " LLMs, avalie os resumos gerados, dando como output o NOME da LLM que tem o melhor resumo e em uma linha separada o level de confiança entre 0 e 10.\n\nORIGINAL:\n" +
      text +
      "\n" +
      summaries
        .map(
          (summary) => `RESUMO de ${summary.model}:
      ${summary.summary}`,
        )
        .join("\n") +
      "\nLembre-se de dar como output apenas o nome da LLM que teve o melhor resumo e seu level de confiança entre 0 e 10";

    try {
      const { response } = await this.ollama.generate({
        model: "llama3.2",
        prompt,
      });

      console.log(
        "Resumos avaliados e salvo o melhor resumo, segundo a LLM classificadora!",
      );

      const filePath = `./src/results/decentralized/evaluation.txt`;
      await fs.writeFile(filePath, response, "utf-8");

      return response;
    } catch (error) {
      console.error("Erro ao avaliar resumos:", error);
      return "Erro ao avaliar resumos";
    }
  }

  async judgeSummary(originalText: string, summary: Summary): Promise<string> {
    const prompt =
      "Dado o texto inicial abaixo, junto com o resumo deste texto gerado, avalie o resumo gerado, dando como output uma crítica construtiva que sirva para indicar os pontos nos resumos que podem ser melhorados.\n\nORIGINAL:\n" +
      originalText +
      "\n" +
        summary + '\n' +
      "\nLembre-se de dar como output uma crítica construtiva que sirva para indicar os pontos nos resumos que podem ser melhorados.";

    try {
      const responses = await Promise.all(
        this.models.map(async (model) => {
          const { response } = await this.ollama.generate({ model, prompt });
          return response;
        }),
      );

      const filePath = `./src/results/decentralized/judgement-${summary.model}.txt`;
      await fs.writeFile(filePath, responses.join("\n"), "utf-8");

      return responses.join("\n\n");
    } catch (error) {
      console.error(`Erro ao avaliar resumo com ${summary.model}:`, error);
      return "Erro ao avaliar resumo";  
    }
  }

}

export { MultiLLMSummarizerDecentralized };
