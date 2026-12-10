using { cuid, managed } from '@sap/cds/common';

namespace policy;

/**
 * An uploaded policy file (.pdf, .txt or .md).
 */
entity Documents : cuid, managed {
  fileName  : String @title: 'Document';
  mediaType : String @Core.IsMediaType;
  content   : LargeBinary @Core.MediaType: mediaType @Core.ContentDisposition.Filename: fileName;
  chunks    : Composition of many Chunks on chunks.document = $self;
}

/**
 * A short passage of a document.
 */
entity Chunks : cuid {
  document : Association to Documents;
  page     : Integer;
  text     : String(2000);
}


// ---------- Vector embeddings (same pattern as the CAP video) ----------

extend Chunks with {
  // Stored calculated element: the database creates the embedding whenever `text` is saved.
  // The model name is ignored on SQLite (@cap-js/ai uses its local model) and used on SAP HANA.
  embedding : Vector = vector_embedding(text, 'DOCUMENT', 'SAP_GXY.20250407') stored;

  similar : Association to many SimilarChunks on similar.self = $self;
}

// Every passage compared with every other passage, using both similarity methods
view SimilarChunks as select from Chunks as self join Chunks as chunk on self.ID != chunk.ID {
  key self.ID as self_ID,
  self : Association to Chunks on self_ID = self.ID,

  key chunk.ID as ID,
  chunk.text as text,
  chunk.document.fileName as fileName,

  cosine_similarity(self.embedding, chunk.embedding) as score    : Double, // higher = more similar
  l2distance(self.embedding, chunk.embedding)        as distance : Double, // lower  = more similar
}
