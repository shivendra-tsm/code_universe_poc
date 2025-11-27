import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';

@Injectable()
export class NvidiaService {
  private readonly logger = new Logger(NvidiaService.name);
  private client: OpenAI;

  constructor() {
    if (!process.env.NVIDIA_API_KEY) {
      this.logger.warn('NVIDIA_API_KEY not set');
    }

    this.client = new OpenAI({
      apiKey: process.env.NVIDIA_API_KEY,
      baseURL: 'https://integrate.api.nvidia.com/v1',
    });

    this.logger.log('NVIDIA client initialized');
  }



  async askForProjectPlan(prompt: string, model = 'deepseek-ai/deepseek-v3.1-terminus') {
    return this.sendChatRequest(
      [
        { role: 'system', content: 'You are an expert project architect. Return ONLY valid JSON per the provided schema. No markdown, no explanations.' },
        { role: 'user', content: prompt },
      ],
      model
    );
  }



  async generateFilesFromAI(
    userPrompt: string,
    model = 'deepseek-ai/deepseek-v3.1-terminus'
  ) {
    const res = await this.sendChatRequest(
      [
        { role: 'system', content: 'You are an expert AI developer. Return ONLY JSON. No explanations.' },
        { role: 'user', content: userPrompt },
      ],
      model
    );

    const text = res.choices[0]?.message?.content?.trim();
    if (!text) throw new Error('No AI response for project files');

    return text; 
  }



  private async sendChatRequest(messages: any[], model: string) {
    try {
      this.logger.log(`Sending request to NVIDIA AI model: ${model}`);
      const res = await this.client.chat.completions.create({
        model,
        messages,
        temperature: 1,
        top_p: 1,
        stream: false,
      });
      this.logger.log('Received response from NVIDIA AI');
      return res;
    } catch (error) {
      this.logger.error(`AI request failed: ${error.message}`);
      throw error;
    }
  }
}
