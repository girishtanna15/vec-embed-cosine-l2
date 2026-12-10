using { policy as my } from '../db/schema';

service PolicyService {
  entity Documents     as projection on my.Documents;
  entity Chunks        as projection on my.Chunks excluding { embedding };
  entity SimilarChunks as projection on my.SimilarChunks;

  // Read an uploaded file, split it into passages and store them (embeddings are created by the database)
  action processDocument(ID : UUID) returns Integer;

  type Method : String enum { cosine; l2; };

  // The policy agent: ranks passages by how close they are to the question
  function searchChunks(question : String, method : Method) returns array of {
    ID       : UUID;
    text     : String;
    fileName : String;
    page     : Integer;
    score    : Double;
  };
}
