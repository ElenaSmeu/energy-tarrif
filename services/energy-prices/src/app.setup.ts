import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Shared by main.ts and e2e tests so both run with identical global config. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  const config = new DocumentBuilder()
    .setTitle('Energy Tariff API')
    .setDescription(
      'Austrian electricity prices, alerts and appliance scheduling',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  // Paths are relative to the global prefix: UI at /api/docs, JSON at /api/docs-json.
  SwaggerModule.setup('docs', app, document, { useGlobalPrefix: true });
}
